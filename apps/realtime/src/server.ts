import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http';
import { Server, type Socket } from 'socket.io';
import {
  REALTIME_PATH,
  realtimeRooms,
  type ClientToServerEvents,
  type DbEvent,
  type DbMessageEvent,
  type RealtimeAck,
  type RealtimeConnectError,
  type ServerToClientEvents,
} from '@rutamigo/config';
import type { TokenVerifier } from './auth';
import { isOriginAllowed } from './cors';
import { blockIndex, isHiddenFor, reactionSummaries, viewMessage, viewPreview } from './chat';
import { parseDbEvent } from './events';
import { errorFields, type Logger } from './logger';
import type { RealtimeStore } from './store';

/** What each socket carries (serializable: the cluster adapter ships it to other replicas). */
export interface SocketData {
  userId: string;
  expiresAt: number;
}

// Inter-server events are unused (the adapter handles broadcasts and fetchSockets).
type InterServerEvents = Record<string, never>;

export type RealtimeIo = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
export type RealtimeSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export interface RealtimeServerOptions {
  verifier: TokenVerifier;
  store: RealtimeStore;
  logger: Logger;
  allowedOrigins: string[];
  domain?: string;
  /** For /health: whether the LISTEN connection is up. */
  isListening: () => boolean;
  /** Called with the io server before it accepts connections (e.g. to attach the cluster adapter). */
  configure?: (io: RealtimeIo) => void;
  /** badge:update debounce per user. */
  badgeDebounceMs?: number;
  /** typing: at most `typingMax` events per `typingWindowMs` per socket. */
  typingMax?: number;
  typingWindowMs?: number;
  now?: () => number;
}

export interface RealtimeServer {
  io: RealtimeIo;
  http: HttpServer;
  /** Handles one raw `ra_events` payload (what the LISTEN client receives). */
  handlePayload(payload: string | undefined): void;
  handleEvent(event: DbEvent): void;
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

const MAX_TIMER_MS = 2_147_483_647;
const ID_MAX = 128;

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= ID_MAX;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const reply = (ack: unknown, result: RealtimeAck) => {
  if (typeof ack === 'function') (ack as (r: RealtimeAck) => void)(result);
};

/** Bounded set of notification ids seen recently: a repeated id means a collapsed row. */
class RecentIds {
  private readonly ids = new Set<string>();
  constructor(private readonly max = 10_000) {}
  /** True when the id was already seen. */
  seen(id: string): boolean {
    if (this.ids.has(id)) {
      this.ids.delete(id);
      this.ids.add(id);
      return true;
    }
    this.ids.add(id);
    if (this.ids.size > this.max) {
      const oldest = this.ids.values().next().value;
      if (oldest !== undefined) this.ids.delete(oldest);
    }
    return false;
  }
}

/**
 * The Socket.IO server. Every server → client event comes from the database (`ra_events`), the
 * only client → client relay is `typing` inside a conversation room joined after a DB check.
 *
 * Replicas: every replica LISTENs to ra_events, so database events are delivered with
 * `io.local` (each replica to its own sockets, no duplicates). Client-originated events
 * (`typing`, presence) go through the adapter and reach the other replicas.
 */
export function createRealtimeServer(opts: RealtimeServerOptions): RealtimeServer {
  const { verifier, store, logger } = opts;
  const now = opts.now ?? Date.now;
  const badgeDebounceMs = opts.badgeDebounceMs ?? 250;
  const typingMax = opts.typingMax ?? 5;
  const typingWindowMs = opts.typingWindowMs ?? 3000;

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    // Socket.IO answers everything under REALTIME_PATH before this handler runs.
    if (req.method === 'GET' && req.url === '/health') {
      const ok = opts.isListening();
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ status: ok ? 'ok' : 'degraded', listening: ok }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });

  const io: RealtimeIo = new Server(http, {
    path: REALTIME_PATH,
    serveClient: false,
    // Small control messages only.
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 25_000,
    pingTimeout: 20_000,
    cors: {
      origin: (origin, callback) => callback(null, isOriginAllowed(origin, opts.allowedOrigins, opts.domain)),
      credentials: true,
    },
  });
  opts.configure?.(io);

  const expiryTimers = new Map<string, NodeJS.Timeout>();
  const recentIds = new RecentIds();
  const pendingBadges = new Map<string, NodeJS.Timeout>();

  const reject = (code: RealtimeConnectError) => new Error(code);

  /** Verifies the token and the account; null = rejected with the given code. */
  async function authenticate(token: unknown): Promise<{ ok: true; data: SocketData } | { ok: false; code: RealtimeConnectError }> {
    if (typeof token !== 'string' || !token) return { ok: false, code: 'unauthorized' };
    let verified;
    try {
      verified = await verifier.verify(token);
    } catch (error) {
      logger.error('token_verify_failed', errorFields(error));
      return { ok: false, code: 'unavailable' };
    }
    if (!verified || verified.expiresAt <= now()) return { ok: false, code: 'unauthorized' };
    try {
      const state = await store.accountState(verified.userId);
      if (state !== 'active') return { ok: false, code: state === 'blocked' ? 'blocked' : 'unauthorized' };
    } catch (error) {
      logger.error('account_state_failed', errorFields(error));
      return { ok: false, code: 'unavailable' };
    }
    return { ok: true, data: { userId: verified.userId, expiresAt: verified.expiresAt } };
  }

  /** At expiry: tell the client and disconnect, unless auth:refresh moved the expiry first. */
  function scheduleExpiry(socket: RealtimeSocket) {
    const existing = expiryTimers.get(socket.id);
    if (existing) clearTimeout(existing);
    const delay = Math.min(MAX_TIMER_MS, Math.max(0, socket.data.expiresAt - now()));
    const timer = setTimeout(() => {
      expiryTimers.delete(socket.id);
      if (!socket.connected) return;
      if (socket.data.expiresAt > now()) {
        scheduleExpiry(socket);
        return;
      }
      socket.emit('auth:expired');
      logger.info('socket_expired', { userId: socket.data.userId });
      socket.disconnect(true);
    }, delay);
    timer.unref?.();
    expiryTimers.set(socket.id, timer);
  }

  io.use(async (socket, next) => {
    const auth: unknown = socket.handshake.auth;
    const result = await authenticate(isObject(auth) ? auth.token : undefined);
    if (!result.ok) return next(reject(result.code));
    socket.data = result.data;
    next();
  });

  /** Sockets of this replica in a room. */
  function localSocketsIn(room: string): RealtimeSocket[] {
    const ids = io.of('/').adapter.rooms.get(room);
    if (!ids) return [];
    const sockets: RealtimeSocket[] = [];
    for (const id of ids) {
      const socket = io.of('/').sockets.get(id);
      if (socket) sockets.push(socket);
    }
    return sockets;
  }

  async function presenceOnConnect(socket: RealtimeSocket, wasOnline: boolean) {
    const userId = socket.data.userId;
    const friends = await store.friendIds(userId);
    if (!friends.length) {
      socket.emit('presence:snapshot', { online: [] });
      return;
    }
    const friendRooms = friends.map(realtimeRooms.user);
    const remote = await io.in(friendRooms).fetchSockets();
    const friendSet = new Set(friends);
    const online = [...new Set(remote.map((s) => s.data.userId))].filter((id) => friendSet.has(id));
    socket.emit('presence:snapshot', { online });
    if (!wasOnline) io.to(friendRooms).emit('presence:update', { userId, online: true });
  }

  async function presenceOnDisconnect(userId: string) {
    const remaining = await io.in(realtimeRooms.user(userId)).fetchSockets();
    if (remaining.length) return;
    const friends = await store.friendIds(userId);
    if (friends.length) io.to(friends.map(realtimeRooms.user)).emit('presence:update', { userId, online: false });
  }

  io.on('connection', async (socket) => {
    const userId = socket.data.userId;
    const userRoom = realtimeRooms.user(userId);
    const typingHits: number[] = [];
    scheduleExpiry(socket);

    socket.on('auth:refresh', async (payload, ack) => {
      const token = isObject(payload) ? payload.token : undefined;
      const result = await authenticate(token);
      if (!result.ok) {
        // 'unavailable' (Supabase down): keep the current session until it expires.
        reply(ack, { ok: false, error: 'unauthorized' });
        if (result.code === 'blocked') socket.disconnect(true);
        return;
      }
      if (result.data.userId !== userId) {
        // A token for somebody else: this socket is done.
        reply(ack, { ok: false, error: 'unauthorized' });
        socket.disconnect(true);
        return;
      }
      socket.data.expiresAt = result.data.expiresAt;
      scheduleExpiry(socket);
      reply(ack, { ok: true });
    });

    socket.on('conversation:join', async (payload, ack) => {
      const conversationId = isObject(payload) ? payload.conversationId : undefined;
      if (!isId(conversationId)) return reply(ack, { ok: false, error: 'invalid' });
      try {
        if (!(await store.canJoinConversation(userId, conversationId))) {
          return reply(ack, { ok: false, error: 'forbidden' });
        }
      } catch (error) {
        logger.error('conversation_join_check_failed', errorFields(error));
        return reply(ack, { ok: false, error: 'forbidden' });
      }
      if (!socket.connected) return;
      await socket.join(realtimeRooms.conversation(conversationId));
      reply(ack, { ok: true });
    });

    socket.on('conversation:leave', async (payload, ack) => {
      const conversationId = isObject(payload) ? payload.conversationId : undefined;
      if (!isId(conversationId)) return reply(ack, { ok: false, error: 'invalid' });
      await socket.leave(realtimeRooms.conversation(conversationId));
      reply(ack, { ok: true });
    });

    socket.on('typing', (payload) => {
      if (!isObject(payload) || !isId(payload.conversationId) || typeof payload.isTyping !== 'boolean') return;
      const room = realtimeRooms.conversation(payload.conversationId);
      if (!socket.rooms.has(room)) return;
      const t = now();
      while (typingHits.length && typingHits[0] <= t - typingWindowMs) typingHits.shift();
      if (typingHits.length >= typingMax) return;
      typingHits.push(t);
      socket.to(room).emit('typing', { conversationId: payload.conversationId, userId, isTyping: payload.isTyping });
    });

    socket.on('disconnect', () => {
      const timer = expiryTimers.get(socket.id);
      if (timer) clearTimeout(timer);
      expiryTimers.delete(socket.id);
      presenceOnDisconnect(userId).catch((error) => logger.error('presence_disconnect_failed', errorFields(error)));
    });

    try {
      // Checked before joining: was any other socket of this user already online (any replica)?
      const before = await io.in(userRoom).fetchSockets();
      if (!socket.connected) return;
      await socket.join(userRoom);
      await presenceOnConnect(socket, before.length > 0);
    } catch (error) {
      logger.error('connection_setup_failed', errorFields(error));
    }
  });

  function scheduleBadge(userId: string) {
    if (pendingBadges.has(userId)) return;
    const timer = setTimeout(() => {
      pendingBadges.delete(userId);
      const room = realtimeRooms.user(userId);
      if (!localSocketsIn(room).length) return;
      store
        .badgeCounts(userId)
        .then((counts) => io.local.to(room).emit('badge:update', counts))
        .catch((error) => logger.error('badge_count_failed', errorFields(error)));
    }, badgeDebounceMs);
    pendingBadges.set(userId, timer);
  }

  /**
   * Chat fan-out. NOTIFY carries ids only, so the message is read ONCE per replica (and only if
   * this replica has sockets) and then shaped per viewer (blocks → hidden). Events of one
   * conversation are processed in order (a promise chain per conversation), so clients receive
   * them in id order.
   */
  async function deliverMessageEvent(event: DbMessageEvent) {
    if (io.of('/').sockets.size === 0) return;
    const fanout = await store.loadMessageFanout(event.conversationId, event.messageId);
    if (!fanout || !fanout.conversationVisible) return;
    const index = blockIndex(fanout.blockedPairs);
    const members = new Set(fanout.memberIds);
    const { message, conversationKind: kind } = fanout;
    const conversationId = event.conversationId;
    // A blocked DM does not exist for either person.
    if (kind === 'dm' && fanout.memberIds.some((a) => fanout.memberIds.some((b) => a !== b && index.has(`${a}|${b}`)))) {
      return;
    }

    const room = realtimeRooms.conversation(conversationId);
    for (const socket of localSocketsIn(room)) {
      const viewer = socket.data.userId;
      if (!members.has(viewer)) {
        // Removed meanwhile (the membership event may still be on its way).
        void socket.leave(room);
        continue;
      }
      switch (event.action) {
        case 'new':
        case 'edited':
          socket.emit(event.action === 'new' ? 'message:new' : 'message:edited', {
            conversationId,
            kind,
            message: viewMessage(message, viewer, index),
          });
          break;
        case 'deleted':
          socket.emit('message:deleted', { conversationId, kind, messageId: message.id });
          break;
        case 'reaction':
          if (isHiddenFor(message, viewer, index) || !event.actorId || !event.emoji) break;
          socket.emit('message:reaction', {
            conversationId,
            kind,
            messageId: message.id,
            reactions: reactionSummaries(message, null).map(({ emoji, count }) => ({ emoji, count })),
            actorId: event.actorId,
            emoji: event.emoji,
            added: event.added === true,
          });
          break;
      }
    }

    // The conversation list (each member's user room) and the chat badge.
    const activity = event.action === 'new' || ((event.action === 'edited' || event.action === 'deleted') && fanout.isLast);
    const badge = message.kind === 'user' && (event.action === 'new' || event.action === 'deleted');
    for (const memberId of members) {
      const userRoom = realtimeRooms.user(memberId);
      if (!localSocketsIn(userRoom).length) continue;
      if (activity) {
        io.local.to(userRoom).emit('conversation:activity', {
          conversationId,
          kind,
          lastMessageId: message.id,
          lastMessageAt: message.createdAt,
          preview: viewPreview(message, memberId, index),
        });
      }
      if (badge && memberId !== message.senderId) scheduleBadge(memberId);
    }
  }

  const messageChains = new Map<string, Promise<void>>();

  function queueMessageEvent(event: DbMessageEvent) {
    const key = event.conversationId;
    const previous = messageChains.get(key) ?? Promise.resolve();
    const next = previous
      .then(() => deliverMessageEvent(event))
      .catch((error) => logger.error('message_fanout_failed', { ...errorFields(error), conversationId: key }))
      .finally(() => {
        if (messageChains.get(key) === next) messageChains.delete(key);
      });
    messageChains.set(key, next);
  }

  function handleEvent(event: DbEvent) {
    switch (event.kind) {
      case 'notification': {
        const collapsed = recentIds.seen(event.id);
        const room = realtimeRooms.user(event.userId);
        if (!localSocketsIn(room).length) return;
        io.local.to(room).emit('notification:new', { id: event.id, type: event.type, collapsed });
        scheduleBadge(event.userId);
        return;
      }
      case 'membership': {
        if (event.action !== 'removed') return;
        const room = `${event.scope}:${event.id}`;
        const sockets = localSocketsIn(realtimeRooms.user(event.userId));
        for (const socket of sockets) void socket.leave(room);
        // Leaving a conversation can change the chat badge.
        if (event.scope === 'conversation' && sockets.length) scheduleBadge(event.userId);
        return;
      }
      case 'message':
        queueMessageEvent(event);
        return;
    }
  }

  function handlePayload(payload: string | undefined) {
    const event = parseDbEvent(payload);
    if (!event) {
      logger.warn('db_event_invalid');
      return;
    }
    handleEvent(event);
  }

  return {
    io,
    http,
    handlePayload,
    handleEvent,
    listen(port, host) {
      return new Promise((resolve, reject) => {
        http.once('error', reject);
        http.listen(port, host, () => {
          http.off('error', reject);
          const address = http.address();
          resolve(typeof address === 'object' && address ? address.port : port);
        });
      });
    },
    async close() {
      for (const timer of expiryTimers.values()) clearTimeout(timer);
      for (const timer of pendingBadges.values()) clearTimeout(timer);
      await Promise.allSettled([...messageChains.values()]);
      expiryTimers.clear();
      pendingBadges.clear();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
}
