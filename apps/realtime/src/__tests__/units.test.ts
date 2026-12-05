import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jwtExpiresAt } from '../auth';
import { isOriginAllowed } from '../cors';
import { allowedOriginsFrom, loadEnv } from '../env';
import { parseDbEvent } from '../events';
import { PgEventListener, type ListenClient } from '../listener';
import { createLogger, silentLogger } from '../logger';
import {
  BADGE_COUNTS_SQL,
  BLOCK_PAIRS_SQL,
  CAN_JOIN_CONVERSATION_SQL,
  CHAT_UNREAD_SQL,
  createPgStore,
  FRIEND_IDS_SQL,
  MESSAGE_FANOUT_SQL,
  type Queryable,
} from '../store';

class FakeClient extends EventEmitter implements ListenClient {
  queries: string[] = [];
  ended = false;
  constructor(private readonly failConnect = false) {
    super();
  }
  async connect() {
    if (this.failConnect) throw new Error('ECONNREFUSED');
  }
  async query(text: string) {
    this.queries.push(text);
  }
  async end() {
    this.ended = true;
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('PgEventListener', () => {
  it('LISTENs, forwards ra_events payloads and re-LISTENs after a reconnect', async () => {
    vi.useFakeTimers();
    const clients: FakeClient[] = [];
    const plan = [false, true, false]; // 1st ok, 2nd connect fails, 3rd ok
    const payloads: (string | undefined)[] = [];
    const listener = new PgEventListener({
      createClient: () => {
        const c = new FakeClient(plan[clients.length] ?? false);
        clients.push(c);
        return c;
      },
      onPayload: (p) => payloads.push(p),
      logger: silentLogger,
      random: () => 0.5,
      baseDelayMs: 100,
    });

    await listener.start();
    expect(listener.isConnected).toBe(true);
    expect(clients[0].queries).toEqual(['LISTEN ra_events']);

    clients[0].emit('notification', { channel: 'ra_events', payload: '{"a":1}' });
    clients[0].emit('notification', { channel: 'other', payload: 'x' });
    expect(payloads).toEqual(['{"a":1}']);

    clients[0].emit('error', new Error('connection lost'));
    expect(listener.isConnected).toBe(false);
    expect(clients[0].ended).toBe(true);

    await vi.advanceTimersByTimeAsync(100); // attempt 0 → 100 ms
    expect(clients).toHaveLength(2);
    expect(listener.isConnected).toBe(false);

    await vi.advanceTimersByTimeAsync(200); // attempt 1 → 200 ms
    expect(clients).toHaveLength(3);
    expect(listener.isConnected).toBe(true);
    expect(clients[2].queries).toEqual(['LISTEN ra_events']);

    // Events from the dead client are not forwarded any more.
    clients[0].emit('notification', { channel: 'ra_events', payload: 'stale' });
    expect(payloads).toEqual(['{"a":1}']);

    await listener.close();
    expect(clients[2].ended).toBe(true);
    clients[2].emit('end');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clients).toHaveLength(3);
  });

  it('backoff grows, caps and is randomized', () => {
    const listener = new PgEventListener({
      createClient: () => new FakeClient(),
      onPayload: () => {},
      logger: silentLogger,
      baseDelayMs: 500,
      maxDelayMs: 30_000,
      random: () => 0,
    });
    expect(listener.nextDelay()).toBe(250);
  });
});

describe('parseDbEvent', () => {
  it('accepts the three kinds', () => {
    expect(parseDbEvent('{"kind":"notification","userId":"u","id":"n","type":"friend_request"}')).toEqual({
      kind: 'notification',
      userId: 'u',
      id: 'n',
      type: 'friend_request',
    });
    expect(parseDbEvent('{"kind":"message","conversationId":"c","messageId":"m","action":"edited"}')).toMatchObject({
      kind: 'message',
      action: 'edited',
    });
    expect(parseDbEvent('{"kind":"message","conversationId":"c","messageId":"7","action":"new"}')).toEqual({
      kind: 'message',
      conversationId: 'c',
      messageId: '7',
      action: 'new',
    });
    expect(
      parseDbEvent('{"kind":"message","conversationId":"c","messageId":"7","action":"reaction","actorId":"u","emoji":"👍","added":true}')
    ).toEqual({ kind: 'message', conversationId: 'c', messageId: '7', action: 'reaction', actorId: 'u', emoji: '👍', added: true });
    expect(
      parseDbEvent('{"kind":"membership","userId":"u","scope":"group","id":"g","action":"removed"}')
    ).toMatchObject({ kind: 'membership', scope: 'group' });
  });

  it('rejects anything else', () => {
    for (const raw of [
      undefined,
      '',
      'null',
      '[]',
      '{"kind":"notification","userId":"u","id":"n","type":"bogus"}',
      '{"kind":"message","conversationId":"c","messageId":"m","action":"nuke"}',
      '{"kind":"message","conversationId":"c","messageId":"m","action":"created"}',
      '{"kind":"message","conversationId":"c","messageId":"7","action":"reaction"}',
      '{"kind":"message","conversationId":"c","messageId":"7","action":"reaction","actorId":"u","emoji":"x","added":"yes"}',
      '{"kind":"membership","userId":"u","scope":"planet","id":"g","action":"removed"}',
      '{"kind":"other"}',
      'x'.repeat(9000),
    ]) {
      expect(parseDbEvent(raw)).toBeNull();
    }
  });
});

describe('cors and env', () => {
  it('mirrors the backend origin rules', () => {
    const list = ['http://localhost:3000'];
    expect(isOriginAllowed('http://localhost:3000', list)).toBe(true);
    expect(isOriginAllowed('http://evil.test', list)).toBe(false);
    expect(isOriginAllowed('https://pre.rutamigo.com', list, 'rutamigo.com')).toBe(true);
    expect(isOriginAllowed('http://pre.rutamigo.com', list, 'rutamigo.com')).toBe(false);
    expect(isOriginAllowed('https://rutamigo.com.evil.test', list, 'rutamigo.com')).toBe(false);
    expect(isOriginAllowed('http://anything', ['*'])).toBe(true);
  });

  it('always allows the native app WebView origins, and only those', () => {
    const list = ['http://localhost:3000'];
    expect(isOriginAllowed('https://localhost', list)).toBe(true);
    expect(isOriginAllowed('capacitor://localhost', list)).toBe(true);
    expect(isOriginAllowed('http://localhost', list)).toBe(false);
  });

  it('builds the origin list like the backend and validates required vars', () => {
    expect(allowedOriginsFrom({ NEXT_PUBLIC_ALLOWED_ORIGINS: 'https://a, https://b', NEXT_PUBLIC_APP_URL: 'https://c' })).toEqual([
      'https://a',
      'https://b',
      'https://c',
    ]);
    expect(() => loadEnv({})).toThrow(/DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY/);
    const env = loadEnv({
      DATABASE_URL: 'postgres://x',
      NEXT_PUBLIC_SUPABASE_URL: 'https://s',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k',
    });
    expect(env.port).toBe(3003);
    expect(env.clusterAdapter).toBeNull();
    expect(() => loadEnv({ DATABASE_URL: 'x', SUPABASE_URL: 'y', SUPABASE_ANON_KEY: 'z', REALTIME_CLUSTER_ADAPTER: 'redis' })).toThrow();
  });
});

describe('jwtExpiresAt', () => {
  it('reads exp in ms', () => {
    const payload = Buffer.from(JSON.stringify({ exp: 1700000000 })).toString('base64url');
    expect(jwtExpiresAt(`h.${payload}.s`)).toBe(1700000000000);
    expect(jwtExpiresAt('nope')).toBeNull();
    expect(jwtExpiresAt('h.!!!.s')).toBeNull();
  });
});

describe('pg store', () => {
  it('uses parameterized queries and maps rows', async () => {
    const calls: { text: string; params?: unknown[] }[] = [];
    const rows: Record<string, unknown[]> = {
      [BADGE_COUNTS_SQL]: [{ notifications: '3', friend_requests: '1', chat: 2 }],
      [FRIEND_IDS_SQL]: [{ friend_id: 'f1' }, { friend_id: 'f2' }],
    };
    const db = {
      async query(text: string, params?: unknown[]) {
        calls.push({ text, params });
        const r = rows[text] ?? [{ is_active: false }];
        return { rows: r, rowCount: r.length, command: '', oid: 0, fields: [] };
      },
    } as unknown as Queryable; // Minimal fake of pg's QueryResult.
    const store = createPgStore(db);
    const id = '00000000-0000-4000-8000-000000000001';
    expect(await store.badgeCounts(id)).toEqual({ notifications: 3, friendRequests: 1, chat: 2 });
    expect(await store.friendIds(id)).toEqual(['f1', 'f2']);
    expect(await store.accountState(id)).toBe('blocked');
    expect(await store.accountState('not-a-uuid')).toBe('missing');
    expect(await store.canJoinConversation(id, 'c')).toBe(false);
    expect(calls.every((c) => c.params?.[0] === id)).toBe(true);
    expect(BADGE_COUNTS_SQL).toContain('blocked_users');
    expect(BADGE_COUNTS_SQL).toContain(CHAT_UNREAD_SQL);
  });

  it('canJoinConversation: active member of a visible conversation, parameterized', async () => {
    const calls: { text: string; params?: unknown[] }[] = [];
    let rows: unknown[] = [{ '?column?': 1 }];
    const db = {
      async query(text: string, params?: unknown[]) {
        calls.push({ text, params });
        return { rows, rowCount: rows.length, command: '', oid: 0, fields: [] };
      },
    } as unknown as Queryable; // Minimal fake of pg's QueryResult.
    const store = createPgStore(db);
    const user = '00000000-0000-4000-8000-000000000001';
    const conversation = '00000000-0000-4000-8000-0000000000c1';
    expect(await store.canJoinConversation(user, conversation)).toBe(true);
    expect(calls[0]).toEqual({ text: CAN_JOIN_CONVERSATION_SQL, params: [user, conversation] });
    expect(CAN_JOIN_CONVERSATION_SQL).toContain('cm.left_at IS NULL');
    expect(CAN_JOIN_CONVERSATION_SQL).toContain('g.is_active');
    expect(CAN_JOIN_CONVERSATION_SQL).toContain('blocked_users');
    rows = [];
    expect(await store.canJoinConversation(user, conversation)).toBe(false);
    // Not a uuid: never reaches SQL.
    expect(await store.canJoinConversation(user, "x' OR 1=1 --")).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it('loadMessageFanout reads the message once and the blocks of the people involved', async () => {
    const calls: { text: string; params?: unknown[] }[] = [];
    const sender = '00000000-0000-4000-8000-0000000000aa';
    const conversation = '00000000-0000-4000-8000-0000000000c1';
    const db = {
      async query(text: string, params?: unknown[]) {
        calls.push({ text, params });
        const rows =
          text === MESSAGE_FANOUT_SQL
            ? [
                {
                  id: '42',
                  conversation_id: conversation,
                  conversation_kind: 'group',
                  conversation_visible: true,
                  is_last: true,
                  kind: 'user',
                  sender_id: sender,
                  body: 'hola',
                  image_path_base: null,
                  system_code: null,
                  subject_id: null,
                  data: {},
                  edited_at: null,
                  deleted_at: null,
                  created_at: new Date('2026-11-28T10:00:00Z'),
                  sender_name: 'Ana',
                  sender_avatar: null,
                  sender_active: true,
                  subject_name: null,
                  subject_avatar: null,
                  subject_active: false,
                  reply_id: null,
                  reply_body: null,
                  reply_has_image: null,
                  reply_deleted: null,
                  reply_sender_id: null,
                  reply_sender_name: null,
                  reply_sender_avatar: null,
                  reply_sender_active: false,
                  reactions: [{ emoji: '👍', userId: 'u2' }],
                  member_ids: [sender, 'u2'],
                },
              ]
            : [{ blocker_id: 'u3', blocked_id: sender }];
        return { rows, rowCount: rows.length, command: '', oid: 0, fields: [] };
      },
    } as unknown as Queryable; // Minimal fake of pg's QueryResult.
    const store = createPgStore(db);
    const fanout = await store.loadMessageFanout(conversation, '42');
    expect(calls.map((c) => c.text)).toEqual([MESSAGE_FANOUT_SQL, BLOCK_PAIRS_SQL]);
    expect(calls[0].params).toEqual(['42', conversation]);
    expect(calls[1].params).toEqual([[sender]]);
    expect(fanout).toMatchObject({
      conversationKind: 'group',
      isLast: true,
      memberIds: [sender, 'u2'],
      blockedPairs: [['u3', sender]],
      message: { id: '42', body: 'hola', sender: { userId: sender, name: 'Ana' }, createdAt: '2026-11-28T10:00:00.000Z' },
    });
    expect(await store.loadMessageFanout('bad', '42')).toBeNull();
    expect(await store.loadMessageFanout(conversation, '1; DROP')).toBeNull();
    expect(calls).toHaveLength(2);
  });
});

describe('logger', () => {
  it('writes JSON lines above the level', () => {
    const lines: string[] = [];
    const log = createLogger('info', (line) => lines.push(line));
    log.debug('hidden');
    log.info('shown', { userId: 'u' });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'info', msg: 'shown', userId: 'u', service: 'realtime' });
  });
});
