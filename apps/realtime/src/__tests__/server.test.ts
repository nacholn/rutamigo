import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { io as connectClient, type Socket as ClientSocket } from 'socket.io-client';
import type {
  BadgeUpdatePayload,
  ClientToServerEvents,
  NotificationNewPayload,
  RealtimeAck,
  ServerToClientEvents,
} from '@rutamigo/config';
import type { TokenVerifier } from '../auth';
import { silentLogger } from '../logger';
import { createRealtimeServer, type RealtimeServer } from '../server';
import type { AccountState, MessageFanout, RealtimeStore, StoredMessage } from '../store';

type Client = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

const ALICE = '00000000-0000-4000-8000-00000000000a';
const BOB = '00000000-0000-4000-8000-00000000000b';
const CAROL = '00000000-0000-4000-8000-00000000000c';
const BLOCKED = '00000000-0000-4000-8000-0000000000ff';

/** Token = `tok:<userId>:<expiresAt ms>`; anything else is invalid. */
const token = (userId: string, ttlMs = 60_000) => `tok:${userId}:${Date.now() + ttlMs}`;

const verifier: TokenVerifier = {
  async verify(t) {
    const [prefix, userId, exp] = t.split(':');
    if (prefix !== 'tok' || !userId) return null;
    const expiresAt = Number(exp);
    return expiresAt > Date.now() ? { userId, expiresAt } : null;
  },
};

type FakeStore = RealtimeStore & {
  friends: Map<string, string[]>;
  joinable: Set<string>;
  /** `${conversationId}:${messageId}` → what loadMessageFanout returns. */
  fanouts: Map<string, MessageFanout>;
  /** messageId → ms the fake read takes. */
  delays: Map<string, number>;
};

function makeStore(): FakeStore {
  const friends = new Map<string, string[]>([
    [ALICE, [BOB]],
    [BOB, [ALICE]],
    [CAROL, []],
  ]);
  const joinable = new Set<string>();
  const fanouts = new Map<string, MessageFanout>();
  const delays = new Map<string, number>();
  return {
    friends,
    joinable,
    fanouts,
    delays,
    async accountState(userId): Promise<AccountState> {
      if (userId === BLOCKED) return 'blocked';
      return [ALICE, BOB, CAROL].includes(userId) ? 'active' : 'missing';
    },
    badgeCounts: vi.fn(async () => ({ notifications: 4, friendRequests: 2, chat: 1 })),
    async friendIds(userId) {
      return friends.get(userId) ?? [];
    },
    async canJoinConversation(userId, conversationId) {
      return joinable.has(`${userId}:${conversationId}`);
    },
    loadMessageFanout: vi.fn(async (conversationId: string, messageId: string) => {
      const delay = delays.get(messageId);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      return fanouts.get(`${conversationId}:${messageId}`) ?? null;
    }),
  };
}

let server: RealtimeServer;
let store: ReturnType<typeof makeStore>;
let url: string;
const clients: Client[] = [];

async function start(overrides: Partial<Parameters<typeof createRealtimeServer>[0]> = {}) {
  store = makeStore();
  server = createRealtimeServer({
    verifier,
    store,
    logger: silentLogger,
    allowedOrigins: ['http://localhost:3000'],
    isListening: () => true,
    badgeDebounceMs: 20,
    ...overrides,
  });
  const port = await server.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${port}`;
}

function client(tok: string | undefined): Client {
  const socket: Client = connectClient(url, {
    path: '/socket.io',
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    auth: tok === undefined ? {} : { token: tok },
  });
  clients.push(socket);
  return socket;
}

const connected = (socket: Client) =>
  new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });

const connectError = (socket: Client) =>
  new Promise<string>((resolve) => socket.once('connect_error', (err) => resolve(err.message)));

const once = <E extends keyof ServerToClientEvents>(socket: Client, event: E) =>
  new Promise<Parameters<ServerToClientEvents[E]>[0]>((resolve) => {
    // Typed wrapper: socket.io-client's overloads cannot express a generic `once` here.
    (socket.once as (e: string, h: (p: Parameters<ServerToClientEvents[E]>[0]) => void) => void)(event, resolve);
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Connected and done with presence setup (the snapshot is the last step). */
async function ready(userId: string, ttlMs?: number): Promise<Client> {
  const socket = client(token(userId, ttlMs));
  const snapshot = once(socket, 'presence:snapshot');
  await connected(socket);
  await snapshot;
  return socket;
}

beforeEach(async () => {
  await start();
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await server.close();
});

describe('handshake auth', () => {
  it('rejects a missing, invalid or expired token', async () => {
    expect(await connectError(client(undefined))).toBe('unauthorized');
    expect(await connectError(client('garbage'))).toBe('unauthorized');
    expect(await connectError(client(`tok:${ALICE}:${Date.now() - 1000}`))).toBe('unauthorized');
  });

  it('rejects blocked accounts and users without a profile', async () => {
    expect(await connectError(client(token(BLOCKED)))).toBe('blocked');
    expect(await connectError(client(token('00000000-0000-4000-8000-000000000099')))).toBe('unauthorized');
  });

  it('reports unavailable when the verifier is down', async () => {
    await server.close();
    await start({ verifier: { verify: async () => Promise.reject(new Error('down')) } });
    expect(await connectError(client(token(ALICE)))).toBe('unavailable');
  });

  it('accepts a valid token', async () => {
    const socket = await ready(ALICE);
    expect(socket.connected).toBe(true);
  });
});

describe('token expiry', () => {
  it('emits auth:expired and disconnects when the token expires', async () => {
    const socket = await ready(ALICE, 300);
    const expired = once(socket, 'auth:expired');
    const disconnected = new Promise<string>((r) => socket.once('disconnect', r));
    await expired;
    expect(await disconnected).toBe('io server disconnect');
  });

  it('auth:refresh with a valid token extends the session', async () => {
    const socket = await ready(ALICE, 300);
    const onExpired = vi.fn();
    socket.on('auth:expired', onExpired);
    const ack = await socket.emitWithAck('auth:refresh', { token: token(ALICE, 60_000) });
    expect(ack).toEqual({ ok: true });
    await sleep(500);
    expect(onExpired).not.toHaveBeenCalled();
    expect(socket.connected).toBe(true);
  });

  it('auth:refresh with an invalid token is refused and the old expiry stands', async () => {
    const socket = await ready(ALICE, 400);
    const ack = await socket.emitWithAck('auth:refresh', { token: 'garbage' });
    expect(ack).toEqual({ ok: false, error: 'unauthorized' });
    await once(socket, 'auth:expired');
  });

  it("auth:refresh with somebody else's token disconnects", async () => {
    const socket = await ready(ALICE);
    const disconnected = new Promise<string>((r) => socket.once('disconnect', r));
    socket.emit('auth:refresh', { token: token(BOB) });
    expect(await disconnected).toBe('io server disconnect');
  });
});

describe('database events', () => {
  it('notification → notification:new + badge:update to that user only', async () => {
    const alice = await ready(ALICE);
    const bob = await ready(BOB);
    const bobGot = vi.fn();
    bob.on('notification:new', bobGot);
    bob.on('badge:update', bobGot);

    const note = once(alice, 'notification:new');
    const badge = once(alice, 'badge:update');
    server.handlePayload(JSON.stringify({ kind: 'notification', userId: ALICE, id: 'n1', type: 'meetup_comment' }));
    expect(await note).toEqual<NotificationNewPayload>({ id: 'n1', type: 'meetup_comment', collapsed: false });
    expect(await badge).toEqual<BadgeUpdatePayload>({ notifications: 4, friendRequests: 2, chat: 1 });
    await sleep(50);
    expect(bobGot).not.toHaveBeenCalled();
  });

  it('a repeated id is collapsed and bursts share one badge query', async () => {
    const alice = await ready(ALICE);
    const notes: NotificationNewPayload[] = [];
    alice.on('notification:new', (p) => notes.push(p));
    const badge = once(alice, 'badge:update');
    for (let i = 0; i < 3; i += 1) {
      server.handlePayload(
        JSON.stringify({ kind: 'notification', userId: ALICE, id: 'n2', type: 'meetup_participant_joined' })
      );
    }
    await badge;
    await sleep(30);
    expect(notes.map((n) => n.collapsed)).toEqual([false, true, true]);
    expect(store.badgeCounts).toHaveBeenCalledTimes(1);
  });

  it('ignores malformed payloads and unknown kinds', async () => {
    const alice = await ready(ALICE);
    const got = vi.fn();
    alice.onAny(got);
    server.handlePayload('not json');
    server.handlePayload(JSON.stringify({ kind: 'notification', userId: ALICE, id: 'x', type: 'nope' }));
    server.handlePayload(JSON.stringify({ kind: 'hack', userId: ALICE }));
    await sleep(60);
    expect(got).not.toHaveBeenCalled();
  });

  it('membership removed makes the user leave the room', async () => {
    store.joinable.add(`${ALICE}:c1`);
    store.joinable.add(`${BOB}:c1`);
    const alice = await ready(ALICE);
    const bob = await ready(BOB);
    expect(await alice.emitWithAck('conversation:join', { conversationId: 'c1' })).toEqual({ ok: true });
    expect(await bob.emitWithAck('conversation:join', { conversationId: 'c1' })).toEqual({ ok: true });

    server.handleEvent({ kind: 'membership', userId: ALICE, scope: 'conversation', id: 'c1', action: 'removed' });
    await sleep(20);

    const aliceGot = vi.fn();
    alice.on('typing', aliceGot);
    bob.emit('typing', { conversationId: 'c1', isTyping: true });
    await sleep(60);
    expect(aliceGot).not.toHaveBeenCalled();
    // And Alice can no longer type into it.
    const bobGot = vi.fn();
    bob.on('typing', bobGot);
    alice.emit('typing', { conversationId: 'c1', isTyping: true });
    await sleep(60);
    expect(bobGot).not.toHaveBeenCalled();
  });
});

describe('conversations and typing', () => {
  it('conversation:join is denied unless canJoinConversation says yes, and validates input', async () => {
    const alice = await ready(ALICE);
    expect(await alice.emitWithAck('conversation:join', { conversationId: 'c1' })).toEqual<RealtimeAck>({
      ok: false,
      error: 'forbidden',
    });
    expect(
      await alice.emitWithAck('conversation:join', { conversationId: '' })
    ).toEqual<RealtimeAck>({ ok: false, error: 'invalid' });
  });

  it('typing reaches only the joined room, never the sender, and is rate-limited', async () => {
    store.joinable.add(`${ALICE}:c1`);
    store.joinable.add(`${BOB}:c1`);
    const alice = await ready(ALICE);
    const bob = await ready(BOB);
    const carol = await ready(CAROL);
    await alice.emitWithAck('conversation:join', { conversationId: 'c1' });
    await bob.emitWithAck('conversation:join', { conversationId: 'c1' });

    const bobGot = vi.fn();
    const carolGot = vi.fn();
    const aliceGot = vi.fn();
    bob.on('typing', bobGot);
    carol.on('typing', carolGot);
    alice.on('typing', aliceGot);

    // Carol has not joined: her typing goes nowhere.
    carol.emit('typing', { conversationId: 'c1', isTyping: true });
    for (let i = 0; i < 8; i += 1) alice.emit('typing', { conversationId: 'c1', isTyping: i % 2 === 0 });
    await sleep(100);

    expect(bobGot).toHaveBeenCalledTimes(5);
    expect(bobGot).toHaveBeenCalledWith({ conversationId: 'c1', userId: ALICE, isTyping: true });
    expect(carolGot).not.toHaveBeenCalled();
    expect(aliceGot).not.toHaveBeenCalled();
  });

  it('does not relay arbitrary client events', async () => {
    const alice = await ready(ALICE);
    const bob = await ready(BOB);
    const got = vi.fn();
    bob.onAny(got);
    // Untyped on purpose: these events are not part of the contract (Bicicita relayed them).
    const raw = alice as unknown as { emit: (event: string, payload: unknown) => void };
    raw.emit('send_message', { to: BOB, text: 'fake' });
    raw.emit('typing_start', { to: BOB });
    raw.emit('notification:new', { id: 'fake', type: 'friend_request', collapsed: false });
    await sleep(80);
    expect(got).not.toHaveBeenCalled();
  });
});

describe('chat message events', () => {
  const C1 = '00000000-0000-4000-8000-0000000000c1';

  const stored = (overrides: Partial<StoredMessage> = {}): StoredMessage => ({
    id: '42',
    conversationId: C1,
    kind: 'user',
    senderId: BOB,
    sender: { userId: BOB, name: 'Bob', avatarPathBase: null },
    subjectId: null,
    subject: null,
    body: 'Salimos a las 8',
    imagePathBase: null,
    systemCode: null,
    data: {},
    editedAt: null,
    deletedAt: null,
    createdAt: '2026-11-28T10:00:00.000Z',
    reply: null,
    reactions: [],
    ...overrides,
  });

  const fanout = (overrides: Partial<MessageFanout> = {}, message: Partial<StoredMessage> = {}): MessageFanout => ({
    conversationKind: 'group',
    conversationVisible: true,
    isLast: true,
    memberIds: [ALICE, BOB, CAROL],
    blockedPairs: [],
    message: stored(message),
    ...overrides,
  });

  async function joined(userId: string) {
    store.joinable.add(`${userId}:${C1}`);
    const socket = await ready(userId);
    expect(await socket.emitWithAck('conversation:join', { conversationId: C1 })).toEqual({ ok: true });
    return socket;
  }

  it('new → message:new (full DTO) to the room, conversation:activity to every member, chat badge to the others', async () => {
    store.fanouts.set(`${C1}:42`, fanout());
    const alice = await joined(ALICE);
    const bob = await joined(BOB);
    // Carol is a member but has not opened the conversation: list event only.
    const carol = await ready(CAROL);
    const carolMessage = vi.fn();
    carol.on('message:new', carolMessage);

    const aliceNew = once(alice, 'message:new');
    const aliceActivity = once(alice, 'conversation:activity');
    const carolActivity = once(carol, 'conversation:activity');
    const aliceBadge = once(alice, 'badge:update');
    const carolBadge = once(carol, 'badge:update');
    const bobBadge = vi.fn();
    bob.on('badge:update', bobBadge);

    server.handlePayload(JSON.stringify({ kind: 'message', conversationId: C1, messageId: '42', action: 'new' }));

    const payload = await aliceNew;
    expect(payload).toMatchObject({ conversationId: C1, kind: 'group' });
    expect(payload.message).toMatchObject({
      id: '42',
      body: 'Salimos a las 8',
      sender: { userId: BOB, name: 'Bob' },
      hidden: false,
      reactions: [],
    });
    const activity = await carolActivity;
    expect(activity).toEqual({
      conversationId: C1,
      kind: 'group',
      lastMessageId: '42',
      lastMessageAt: '2026-11-28T10:00:00.000Z',
      preview: expect.objectContaining({ id: '42', body: 'Salimos a las 8', senderName: 'Bob', hidden: false }),
    });
    expect((await aliceActivity).lastMessageId).toBe('42');
    expect(await aliceBadge).toEqual({ notifications: 4, friendRequests: 2, chat: 1 });
    await carolBadge;
    await sleep(50);
    // The sender's own badge does not change; Carol is not in the room.
    expect(bobBadge).not.toHaveBeenCalled();
    expect(carolMessage).not.toHaveBeenCalled();
    // One read of the message for the whole fan-out.
    expect(store.loadMessageFanout).toHaveBeenCalledTimes(1);
  });

  it('a viewer blocked with the sender gets the message hidden and no preview', async () => {
    store.fanouts.set(`${C1}:42`, fanout({ blockedPairs: [[ALICE, BOB]] }));
    const alice = await joined(ALICE);
    const carol = await joined(CAROL);
    const aliceNew = once(alice, 'message:new');
    const carolNew = once(carol, 'message:new');
    const aliceActivity = once(alice, 'conversation:activity');
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '42', action: 'new' });
    const hidden = (await aliceNew).message;
    expect(hidden).toMatchObject({ id: '42', hidden: true, body: null, sender: null, reactions: [] });
    expect((await carolNew).message).toMatchObject({ hidden: false, body: 'Salimos a las 8' });
    expect((await aliceActivity).preview).toBeNull();
  });

  it('a blocked DM delivers nothing', async () => {
    store.fanouts.set(`${C1}:42`, fanout({ conversationKind: 'dm', memberIds: [ALICE, BOB], blockedPairs: [[BOB, ALICE]] }));
    const alice = await joined(ALICE);
    const got = vi.fn();
    alice.onAny(got);
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '42', action: 'new' });
    await sleep(80);
    expect(got).not.toHaveBeenCalled();
  });

  it('edited / deleted / reaction reach the room with their payloads', async () => {
    const alice = await joined(ALICE);

    store.fanouts.set(`${C1}:42`, fanout({ isLast: false }, { body: 'Salimos a las 9', editedAt: '2026-11-28T10:01:00.000Z' }));
    const edited = once(alice, 'message:edited');
    const activity = vi.fn();
    alice.on('conversation:activity', activity);
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '42', action: 'edited' });
    expect((await edited).message).toMatchObject({ body: 'Salimos a las 9', editedAt: '2026-11-28T10:01:00.000Z' });

    store.fanouts.set(
      `${C1}:42`,
      fanout({ isLast: false }, { reactions: [{ emoji: '👍', userId: BOB }, { emoji: '👍', userId: ALICE }, { emoji: '🔥', userId: BOB }] })
    );
    const reaction = once(alice, 'message:reaction');
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '42', action: 'reaction', actorId: ALICE, emoji: '👍', added: true });
    expect(await reaction).toEqual({
      conversationId: C1,
      kind: 'group',
      messageId: '42',
      reactions: [
        { emoji: '👍', count: 2 },
        { emoji: '🔥', count: 1 },
      ],
      actorId: ALICE,
      emoji: '👍',
      added: true,
    });

    store.fanouts.set(`${C1}:42`, fanout({ isLast: false }, { body: null, deletedAt: '2026-11-28T10:02:00.000Z' }));
    const deleted = once(alice, 'message:deleted');
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '42', action: 'deleted' });
    expect(await deleted).toEqual({ conversationId: C1, kind: 'group', messageId: '42' });
    await sleep(40);
    // Not the last message: the list preview did not change.
    expect(activity).not.toHaveBeenCalled();
  });

  it('events of one conversation are delivered in order even if the reads finish out of order', async () => {
    const alice = await joined(ALICE);
    store.fanouts.set(`${C1}:1`, fanout({}, { id: '1' }));
    store.fanouts.set(`${C1}:2`, fanout({}, { id: '2' }));
    store.delays.set('1', 60);
    const ids: string[] = [];
    alice.on('message:new', (p) => ids.push(p.message.id));
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '1', action: 'new' });
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '2', action: 'new' });
    await sleep(150);
    expect(ids).toEqual(['1', '2']);
  });

  it('a socket that is no longer a member is taken out of the room instead of receiving', async () => {
    store.fanouts.set(`${C1}:42`, fanout({ memberIds: [BOB] }));
    const alice = await joined(ALICE);
    const got = vi.fn();
    alice.on('message:new', got);
    server.handleEvent({ kind: 'message', conversationId: C1, messageId: '42', action: 'new' });
    await sleep(60);
    expect(got).not.toHaveBeenCalled();
    // Out of the room: typing from Bob does not reach her either.
    const bob = await joined(BOB);
    const typing = vi.fn();
    alice.on('typing', typing);
    bob.emit('typing', { conversationId: C1, isTyping: true });
    await sleep(60);
    expect(typing).not.toHaveBeenCalled();
  });

  it('membership removed from a conversation refreshes the chat badge', async () => {
    const alice = await joined(ALICE);
    const badge = once(alice, 'badge:update');
    server.handleEvent({ kind: 'membership', userId: ALICE, scope: 'conversation', id: C1, action: 'removed' });
    expect(await badge).toMatchObject({ chat: 1 });
  });
});

describe('presence', () => {
  it('snapshot lists only online friends; updates on first connect and last disconnect', async () => {
    const carol = await ready(CAROL);
    const bob = await ready(BOB);

    const update = once(bob, 'presence:update');
    const alice = client(token(ALICE));
    const snapshot = once(alice, 'presence:snapshot');
    await connected(alice);
    // Carol is online but not a friend: not listed.
    expect(await snapshot).toEqual({ online: [BOB] });
    expect(await update).toEqual({ userId: ALICE, online: true });

    // A second tab of Alice is not a new "online".
    const bobUpdates = vi.fn();
    bob.on('presence:update', bobUpdates);
    const alice2 = await ready(ALICE);
    await sleep(50);
    expect(bobUpdates).not.toHaveBeenCalled();

    alice.disconnect();
    await sleep(80);
    expect(bobUpdates).not.toHaveBeenCalled();
    const offline = once(bob, 'presence:update');
    alice2.disconnect();
    expect(await offline).toEqual({ userId: ALICE, online: false });

    const carolGot = vi.fn();
    carol.on('presence:update', carolGot);
    await sleep(30);
    expect(carolGot).not.toHaveBeenCalled();
  });
});

describe('health', () => {
  it('is 200 when LISTEN is connected and 503 otherwise', async () => {
    expect((await fetch(`${url}/health`)).status).toBe(200);
    await server.close();
    await start({ isListening: () => false });
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: 'degraded', listening: false });
    expect((await fetch(`${url}/other`)).status).toBe(404);
  });
});
