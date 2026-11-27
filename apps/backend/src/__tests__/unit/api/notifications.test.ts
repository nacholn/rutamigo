import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_DEFAULTS, NOTIFICATION_TYPES } from '@rutamigo/config';
import { query } from '@/lib/db';
import { GET as LIST } from '@/app/api/private/notifications/route';
import { GET as COUNT } from '@/app/api/private/notifications/unread-count/route';
import { POST as READ_ALL } from '@/app/api/private/notifications/read-all/route';
import { DELETE, PATCH } from '@/app/api/private/notifications/[id]/route';
import {
  GET as PREFS_GET,
  PATCH as PREFS_PATCH,
} from '@/app/api/private/notification-preferences/route';
import { encodeCursor } from '@/lib/pagination';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  noParams,
  OTHER_USER_ID,
  routeParams,
  summaryRow,
  USER_ID,
  type FakeResult,
} from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const N1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const N2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const notificationRow = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  type: 'friend_request',
  related_type: 'friend_request',
  related_id: N2,
  action_url: '/private/contacts?tab=requests',
  data: {},
  is_read: false,
  read_at: null,
  created_at: new Date('2026-11-27T10:00:00.123Z'),
  cursor_at: '2026-11-27T10:00:00.123456Z',
  actor_visible: true,
  ...summaryRow(OTHER_USER_ID, 'Ana'),
  ...overrides,
});

let extra: (sql: string, params: unknown[]) => FakeResult | undefined;
let accountActive: boolean | null;

const calls = () => mockedQuery.mock.calls.map(([sql, params]) => [String(sql), params ?? []] as [string, unknown[]]);
const callWith = (fragment: string) => calls().find(([sql]) => sql.includes(fragment));

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });
const idParams = (id: string) => routeParams({ id });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  accountActive = null;
  extra = () => undefined;
  mockedQuery.mockImplementation(
    fakeDb((sql, params) => {
      if (sql.startsWith('SELECT is_active FROM profiles')) {
        return { rows: accountActive === null ? [] : [{ is_active: accountActive }] };
      }
      const answer = extra(sql, params);
      if (answer) return answer;
      if (sql.includes('SELECT COUNT(*) AS count FROM notifications')) return { rows: [{ count: '7' }] };
      return undefined;
    })
  );
});

describe('auth tiers', () => {
  const routes: [string, () => Promise<Response>][] = [
    ['list', () => LIST(req('/api/private/notifications', 'GET', undefined, false), noParams)],
    ['count', () => COUNT(req('/api/private/notifications/unread-count', 'GET', undefined, false), noParams)],
    ['read-all', () => READ_ALL(req('/api/private/notifications/read-all', 'POST', {}, false), noParams)],
    ['patch', () => PATCH(req(`/api/private/notifications/${N1}`, 'PATCH', { read: true }, false), idParams(N1))],
    ['delete', () => DELETE(req(`/api/private/notifications/${N1}`, 'DELETE', undefined, false), idParams(N1))],
    ['prefs get', () => PREFS_GET(req('/api/private/notification-preferences', 'GET', undefined, false), noParams)],
    ['prefs patch', () => PREFS_PATCH(req('/api/private/notification-preferences', 'PATCH', {}, false), noParams)],
  ];

  it.each(routes)('%s without a token → 401 and no query', async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('a blocked account → 403', async () => {
    accountActive = false;
    const res = await LIST(req('/api/private/notifications'), noParams);
    expect(res.status).toBe(403);
    expect(callWith('FROM notifications')).toBeUndefined();
  });
});

describe('GET /api/private/notifications', () => {
  it('lists my notifications with the actor summary and keyset paging', async () => {
    extra = (sql) =>
      sql.includes('FROM notifications n') ? { rows: [notificationRow(N1), notificationRow(N2)] } : undefined;
    const res = await LIST(req('/api/private/notifications?limit=1'), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items).toEqual([
      {
        id: N1,
        type: 'friend_request',
        actor: expect.objectContaining({ userId: OTHER_USER_ID, name: 'Ana' }),
        relatedType: 'friend_request',
        relatedId: N2,
        actionUrl: '/private/contacts?tab=requests',
        data: {},
        isRead: false,
        readAt: null,
        createdAt: '2026-11-27T10:00:00.123Z',
      },
    ]);
    expect(data.nextCursor).toBe(encodeCursor({ k: '2026-11-27T10:00:00.123456Z', id: N1 }));

    const [sql, params] = callWith('FROM notifications n')!;
    expect(params).toEqual([USER_ID, 2]);
    expect(sql).toContain('ORDER BY n.created_at DESC, n.id DESC');
    expect(sql).not.toContain('NOT n.is_read');
    expect(sql).toContain('bu.blocker_id = $1::uuid'); // actor block filter
  });

  it('hides the actor when blocked/inactive (actor_visible false) and when there is none', async () => {
    extra = (sql) =>
      sql.includes('FROM notifications n')
        ? { rows: [notificationRow(N1, { actor_visible: false }), notificationRow(N2, { actor_visible: false, user_id: null })] }
        : undefined;
    const { data } = await (await LIST(req('/api/private/notifications'), noParams)).json();
    expect(data.items.map((i: { actor: unknown }) => i.actor)).toEqual([null, null]);
    expect(data.nextCursor).toBeNull();
  });

  it('defaults to 20 and caps the limit at 50', async () => {
    await LIST(req('/api/private/notifications'), noParams);
    expect(callWith('FROM notifications n')![1][1]).toBe(21);
    mockedQuery.mockClear();
    await LIST(req('/api/private/notifications?limit=500'), noParams);
    expect(callWith('FROM notifications n')![1][1]).toBe(51);
  });

  it('unreadOnly and the cursor go to SQL as conditions and parameters', async () => {
    const cursor = encodeCursor({ k: '2026-11-27T10:00:00.123456Z', id: N1 });
    const res = await LIST(req(`/api/private/notifications?unreadOnly=true&cursor=${cursor}`), noParams);
    expect(res.status).toBe(200);
    const [sql, params] = callWith('FROM notifications n')!;
    expect(sql).toContain('NOT n.is_read');
    expect(sql).toContain('(n.created_at, n.id) < ($3::timestamptz, $4::uuid)');
    expect(params).toEqual([USER_ID, 21, '2026-11-27T10:00:00.123456Z', N1]);
  });

  it.each([
    ['unreadOnly=yes', 'unreadOnly'],
    ['cursor=not-a-cursor', 'cursor'],
  ])('%s → 400', async (qs, field) => {
    const res = await LIST(req(`/api/private/notifications?${qs}`), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field });
    expect(callWith('FROM notifications n')).toBeUndefined();
  });

  it('never leaks internals on a DB error', async () => {
    extra = (sql) => {
      if (sql.includes('FROM notifications n')) throw new Error('relation "notifications" does not exist');
      return undefined;
    };
    const res = await LIST(req('/api/private/notifications'), noParams);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Internal server error' });
  });
});

describe('GET /api/private/notifications/unread-count', () => {
  it('counts every unread notification of mine', async () => {
    const res = await COUNT(req('/api/private/notifications/unread-count'), noParams);
    expect((await res.json()).data).toEqual({ count: 7 });
    const [sql, params] = callWith('COUNT(*)')!;
    expect(sql).toContain('NOT is_read');
    expect(params).toEqual([USER_ID]);
  });
});

describe('PATCH /api/private/notifications/:id', () => {
  const readAt = new Date('2026-11-27T11:00:00Z');

  it('marks my notification read and returns the new unread count', async () => {
    extra = (sql) =>
      sql.startsWith('UPDATE notifications') ? { rows: [{ id: N1, is_read: true, read_at: readAt }] } : undefined;
    const res = await PATCH(req(`/api/private/notifications/${N1}`, 'PATCH', { read: true }), idParams(N1));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ id: N1, isRead: true, readAt: readAt.toISOString(), unreadCount: 7 });
    const [sql, params] = callWith('UPDATE notifications')!;
    expect(sql).toContain('WHERE id = $1 AND user_id = $2');
    expect(sql).toContain('COALESCE(read_at, NOW())'); // idempotent: keeps the first readAt
    expect(params).toEqual([N1, USER_ID, true]);
  });

  it('marks it unread', async () => {
    extra = (sql) =>
      sql.startsWith('UPDATE notifications') ? { rows: [{ id: N1, is_read: false, read_at: null }] } : undefined;
    const res = await PATCH(req(`/api/private/notifications/${N1}`, 'PATCH', { read: false }), idParams(N1));
    expect((await res.json()).data).toMatchObject({ isRead: false, readAt: null });
    expect(callWith('UPDATE notifications')![1]).toEqual([N1, USER_ID, false]);
  });

  it("someone else's (or a missing) notification → 404", async () => {
    const res = await PATCH(req(`/api/private/notifications/${N2}`, 'PATCH', { read: true }), idParams(N2));
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'notification_not_found' });
  });

  it.each([
    ['bad id', 'nope', { read: true }, { field: 'id' }],
    ['read missing', N1, {}, { field: 'read' }],
    ['read not boolean', N1, { read: 'yes' }, { field: 'read' }],
  ])('%s → 400', async (_name, id, body, details) => {
    const res = await PATCH(req(`/api/private/notifications/${id}`, 'PATCH', body), idParams(id));
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual(details);
    expect(callWith('UPDATE notifications')).toBeUndefined();
  });
});

describe('POST /api/private/notifications/read-all', () => {
  beforeEach(() => {
    extra = (sql) => (sql.startsWith('UPDATE notifications') ? { rowCount: 3 } : undefined);
  });

  it('without a body marks everything of mine', async () => {
    const res = await READ_ALL(req('/api/private/notifications/read-all', 'POST'), noParams);
    expect((await res.json()).data).toEqual({ updated: 3, unreadCount: 7 });
    const [sql, params] = callWith('UPDATE notifications')!;
    expect(sql).toContain('WHERE user_id = $1 AND NOT is_read');
    expect(sql).not.toContain('created_at');
    expect(params).toEqual([USER_ID]);
  });

  it('with `before` leaves newer notifications unread', async () => {
    const res = await READ_ALL(
      req('/api/private/notifications/read-all', 'POST', { before: '2026-11-27T10:00:00.123Z' }),
      noParams
    );
    expect(res.status).toBe(200);
    const [sql, params] = callWith('UPDATE notifications')!;
    expect(sql).toContain("created_at < $2::timestamptz + interval '1 millisecond'");
    expect(params).toEqual([USER_ID, '2026-11-27T10:00:00.123Z']);
  });

  it.each([['yesterday'], [123], ['2026-13-45T99:00:00Z']])('before = %j → 400', async (before) => {
    const res = await READ_ALL(req('/api/private/notifications/read-all', 'POST', { before }), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'before' });
  });

  it('malformed JSON → 400', async () => {
    const res = await READ_ALL(req('/api/private/notifications/read-all', 'POST', '{nope'), noParams);
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/private/notifications/:id', () => {
  it('deletes my notification', async () => {
    extra = (sql) => (sql.startsWith('DELETE FROM notifications') ? { rowCount: 1 } : undefined);
    const res = await DELETE(req(`/api/private/notifications/${N1}`, 'DELETE'), idParams(N1));
    expect((await res.json()).data).toEqual({ id: N1, deleted: true, unreadCount: 7 });
    expect(callWith('DELETE FROM notifications')![1]).toEqual([N1, USER_ID]);
  });

  it("someone else's → 404", async () => {
    const res = await DELETE(req(`/api/private/notifications/${N2}`, 'DELETE'), idParams(N2));
    expect(res.status).toBe(404);
  });

  it('bad id → 400', async () => {
    const res = await DELETE(req('/api/private/notifications/1', 'DELETE'), idParams('1'));
    expect(res.status).toBe(400);
  });
});

describe('/api/private/notification-preferences', () => {
  it('GET merges what is stored over the defaults (ignoring junk)', async () => {
    extra = (sql) =>
      sql.startsWith('SELECT notification_preferences FROM profiles')
        ? {
            rows: [
              {
                notification_preferences: {
                  meetup_comment: { inApp: false, push: 'x' },
                  old_type: { inApp: false },
                },
              },
            ],
          }
        : undefined;
    const res = await PREFS_GET(req('/api/private/notification-preferences'), noParams);
    const { data } = await res.json();
    expect(Object.keys(data).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    expect(data.meetup_comment).toEqual({ ...NOTIFICATION_DEFAULTS.meetup_comment, inApp: false });
    expect(data.friend_request).toEqual(NOTIFICATION_DEFAULTS.friend_request);
  });

  it('GET without a profile → 403 no_profile', async () => {
    const res = await PREFS_GET(req('/api/private/notification-preferences'), noParams);
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });
  });

  it('PATCH sends the validated patch as one JSON parameter and returns the merged set', async () => {
    extra = (sql) =>
      sql.startsWith('UPDATE profiles p')
        ? { rows: [{ notification_preferences: { meetup_updated: { push: false } } }] }
        : undefined;
    const body = { meetup_updated: { push: false } };
    const res = await PREFS_PATCH(req('/api/private/notification-preferences', 'PATCH', body), noParams);
    expect(res.status).toBe(200);
    expect((await res.json()).data.meetup_updated).toEqual({ inApp: true, push: false, email: false });
    const [sql, params] = callWith('UPDATE profiles p')!;
    expect(sql).toContain('jsonb_each($2::jsonb)');
    expect(params).toEqual([USER_ID, JSON.stringify(body)]);
  });

  it.each([
    ['unknown type', { system: { inApp: false } }, { field: 'system', code: 'unknown_type' }],
    ['channels not an object', { friend_request: true }, { field: 'friend_request', code: 'invalid_channels' }],
    ['unknown channel', { friend_request: { sms: true } }, { field: 'friend_request.sms', code: 'unknown_channel' }],
    ['not boolean', { friend_request: { push: 1 } }, { field: 'friend_request.push', code: 'not_boolean' }],
  ])('PATCH %s → 400', async (_name, body, details) => {
    const res = await PREFS_PATCH(req('/api/private/notification-preferences', 'PATCH', body), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual(details);
    expect(callWith('UPDATE profiles p')).toBeUndefined();
  });

  it('PATCH a non-object body → 400', async () => {
    const res = await PREFS_PATCH(req('/api/private/notification-preferences', 'PATCH', '[1]'), noParams);
    expect(res.status).toBe(400);
  });
});
