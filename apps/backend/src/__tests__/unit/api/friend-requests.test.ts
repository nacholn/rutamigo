import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET, POST } from '@/app/api/private/friend-requests/route';
import { DELETE, PATCH } from '@/app/api/private/friend-requests/[requestId]/route';
import { GET as COUNT } from '@/app/api/private/friend-requests/count/route';
import { encodeCursor } from '@/lib/pagination';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  noParams,
  OTHER_USER_ID,
  REQUEST_ID,
  routeParams,
  summaryRow,
  USER_ID,
  notificationInserts,
} from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

const NEW_ID = '55555555-5555-4555-8555-555555555555';
const created = new Date('2026-11-20T10:00:00Z');

interface State {
  profiles: Record<string, boolean>;
  blocked: boolean;
  friends: boolean;
  pending: { id: string; requester_id: string }[];
  lastAnswered: { in_cooldown: boolean; retry_after: Date } | null;
  request: {
    id: string;
    requester_id: string;
    addressee_id: string;
    status: string;
    responded_at: Date | null;
  } | null;
  cancelled: number;
  listRows: unknown[];
  count: string;
  policy: { policy: string; shares_group: boolean } | null;
}

let state: State;

function itemRow(status = 'pending', direction = 'sent') {
  return {
    id: NEW_ID,
    status,
    created_at: created,
    responded_at: status === 'pending' ? null : created,
    cursor_k: '',
    direction,
    ...summaryRow(OTHER_USER_ID, 'Luis'),
  };
}

const handler = (sql: string) => {
  if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] };
  if (sql.includes('FROM profiles WHERE user_id = ANY')) {
    return {
      rows: Object.entries(state.profiles).map(([user_id, is_active]) => ({ user_id, is_active })),
    };
  }
  if (sql.startsWith('SELECT 1 FROM blocked_users')) return { rows: state.blocked ? [{}] : [] };
  if (sql.startsWith('SELECT 1 FROM friendships')) return { rows: state.friends ? [{}] : [] };
  if (sql.startsWith('SELECT id, requester_id FROM friend_requests')) return { rows: state.pending };
  if (sql.includes('AS policy')) return { rows: state.policy ? [state.policy] : [] };
  if (sql.includes('AS in_cooldown')) return { rows: state.lastAnswered ? [state.lastAnswered] : [] };
  if (sql.startsWith('INSERT INTO friend_requests')) return { rows: [{ id: NEW_ID }] };
  if (sql.startsWith('SELECT id, requester_id, addressee_id, status, responded_at')) {
    return { rows: state.request ? [state.request] : [] };
  }
  if (sql.startsWith('UPDATE friend_requests SET status = $2')) {
    return { rows: [{ responded_at: created }] };
  }
  if (sql.startsWith('DELETE FROM friend_requests WHERE id = $1')) return { rowCount: state.cancelled };
  if (sql.startsWith('SELECT 1 FROM friend_requests WHERE id = $1')) {
    return { rows: state.request ? [{}] : [] };
  }
  if (sql.includes("CASE WHEN fr.addressee_id = $2 THEN 'received'")) {
    return { rows: [itemRow(state.pending.some((p) => p.requester_id === OTHER_USER_ID) ? 'accepted' : 'pending')] };
  }
  if (sql.includes('ORDER BY fr.created_at DESC')) return { rows: state.listRows };
  if (sql.includes('SELECT COUNT(*) AS count')) return { rows: [{ count: state.count }] };
  return undefined;
};

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  state = {
    profiles: { [USER_ID]: true, [OTHER_USER_ID]: true },
    blocked: false,
    friends: false,
    pending: [],
    lastAnswered: null,
    request: null,
    cancelled: 0,
    listRows: [],
    count: '0',
    policy: { policy: 'everyone', shares_group: false },
  };
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

describe('auth', () => {
  it('answers 401 without a token on every handler', async () => {
    const params = routeParams({ requestId: REQUEST_ID });
    expect((await GET(req('/api/private/friend-requests', 'GET', undefined, false), noParams)).status).toBe(401);
    expect((await POST(req('/api/private/friend-requests', 'POST', { userId: OTHER_USER_ID }, false), noParams)).status).toBe(401);
    expect((await PATCH(req('/x', 'PATCH', { action: 'accept' }, false), params)).status).toBe(401);
    expect((await DELETE(req('/x', 'DELETE', undefined, false), params)).status).toBe(401);
    expect((await COUNT(req('/x', 'GET', undefined, false), noParams)).status).toBe(401);
    expect(mockedTransaction).not.toHaveBeenCalled();
  });
});

describe('GET /api/private/friend-requests', () => {
  const rows = [1, 2, 3].map((n) => ({
    id: `0000000${n}-0000-4000-8000-000000000000`,
    status: 'pending',
    created_at: created,
    responded_at: null,
    cursor_k: `2026-11-2${n}T10:00:00.000001Z`,
    ...summaryRow(OTHER_USER_ID, `Luis ${n}`),
  }));

  it('lists received requests with the requester summary and a next cursor', async () => {
    state.listRows = rows;
    const res = await GET(req('/api/private/friend-requests?limit=2'), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items).toHaveLength(2);
    expect(data.items[0]).toEqual({
      id: rows[0].id,
      status: 'pending',
      direction: 'received',
      createdAt: '2026-11-20T10:00:00.000Z',
      respondedAt: null,
      user: {
        userId: OTHER_USER_ID,
        name: 'Luis 1',
        avatarPathBase: null,
        municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
        primarySport: 'trail',
      },
    });
    expect(data.nextCursor).toBe(encodeCursor({ k: rows[1].cursor_k, id: rows[1].id }));

    const [sql, params] = callsWith('ORDER BY fr.created_at DESC')[0];
    expect(sql).toContain('fr.addressee_id = $1');
    expect(sql).toContain('JOIN profiles p ON p.user_id = fr.requester_id AND p.is_active');
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM blocked_users bu');
    expect(params).toEqual([USER_ID, null, null, 3]);
  });

  it('lists sent ones from a cursor', async () => {
    const cursor = encodeCursor({ k: '2026-11-21T10:00:00.000001Z', id: rows[0].id });
    const res = await GET(req(`/api/private/friend-requests?direction=sent&cursor=${cursor}`), noParams);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ items: [], nextCursor: null });
    const [sql, params] = callsWith('ORDER BY fr.created_at DESC')[0];
    expect(sql).toContain('fr.requester_id = $1');
    expect(params).toEqual([USER_ID, '2026-11-21T10:00:00.000001Z', rows[0].id, 21]);
  });

  it('rejects an invalid direction and an invalid cursor', async () => {
    let res = await GET(req('/api/private/friend-requests?direction=all'), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'direction' });

    res = await GET(req('/api/private/friend-requests?cursor=garbage'), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'cursor' });
    expect(callsWith('FROM friend_requests fr')).toHaveLength(0);
  });
});

describe('POST /api/private/friend-requests', () => {
  const send = (body: unknown) => POST(req('/api/private/friend-requests', 'POST', body), noParams);

  it('creates the request, notifies the addressee and answers 201', async () => {
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toMatchObject({ id: NEW_ID, status: 'pending', direction: 'sent' });

    expect(callsWith('INSERT INTO friend_requests')[0][1]).toEqual([USER_ID, OTHER_USER_ID]);
    expect(callsWith('pg_advisory_xact_lock')).toHaveLength(1);
    const [notification] = notificationInserts(allCalls());
    expect(notification).toEqual([
      OTHER_USER_ID,
      'friend_request',
      USER_ID,
      'friend_request',
      NEW_ID,
      '/private/contacts?tab=requests',
      '{}',
    ]);
  });

  describe('friend_requests_from (privacy)', () => {
    it.each([
      ['nobody', false],
      ['shared_groups', false],
    ])('answers 403 friend_requests_closed when the target accepts %s (shares group: %s)', async (policy, shares) => {
      state.policy = { policy, shares_group: shares };
      const res = await send({ userId: OTHER_USER_ID });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        success: false,
        error: 'This person does not accept friend requests from you',
        details: { reason: 'friend_requests_closed' },
      });
      expect(callsWith('INSERT INTO friend_requests')).toHaveLength(0);
      expect(callsWith('INSERT INTO notifications')).toHaveLength(0);
    });

    it('lets people who share an active group ask when the target accepts shared_groups', async () => {
      state.policy = { policy: 'shared_groups', shares_group: true };
      expect((await send({ userId: OTHER_USER_ID })).status).toBe(201);
      const [sql, params] = callsWith('AS policy')[0];
      expect(sql).toContain("b.status = 'active'");
      expect(sql).toContain('g.is_active');
      expect(params).toEqual([USER_ID, OTHER_USER_ID]);
    });

    it('still auto-accepts a crossed request from someone who closed requests (they asked first)', async () => {
      state.policy = { policy: 'nobody', shares_group: false };
      state.pending = [{ id: REQUEST_ID, requester_id: OTHER_USER_ID }];
      expect((await send({ userId: OTHER_USER_ID })).status).toBe(201);
      expect(callsWith('AS policy')).toHaveLength(0);
    });

    it('treats a vanished target profile as closed', async () => {
      state.policy = null;
      expect((await send({ userId: OTHER_USER_ID })).status).toBe(403);
    });
  });

  it('validates the body and rejects asking yourself', async () => {
    for (const body of [{}, { userId: 'nope' }, { userId: 42 }, 'not json']) {
      const res = await send(body);
      expect(res.status).toBe(400);
      expect((await res.json()).details).toEqual({ field: 'userId' });
    }
    const res = await send({ userId: USER_ID });
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ reason: 'self' });
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('hides blocks either way, missing and inactive users behind the same 404', async () => {
    const expectHidden = async () => {
      const res = await send({ userId: OTHER_USER_ID });
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toEqual({ success: false, error: 'User not available', details: { reason: 'user_not_available' } });
    };
    state.blocked = true;
    await expectHidden();
    state.blocked = false;
    state.profiles[OTHER_USER_ID] = false;
    await expectHidden();
    delete state.profiles[OTHER_USER_ID];
    await expectHidden();
    expect(callsWith('INSERT INTO friend_requests')).toHaveLength(0);
    expect(callsWith('INSERT INTO notifications')).toHaveLength(0);
  });

  it('answers 403 no_profile before the onboarding', async () => {
    delete state.profiles[USER_ID];
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });
  });

  it('answers 409 when already friends', async () => {
    state.friends = true;
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(409);
    expect((await res.json()).details).toEqual({ reason: 'already_friends' });
  });

  it('is idempotent: a second POST returns the pending request with 200 and no new notification', async () => {
    state.pending = [{ id: NEW_ID, requester_id: USER_ID }];
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ id: NEW_ID, status: 'pending' });
    expect(callsWith('INSERT INTO friend_requests')).toHaveLength(0);
    expect(callsWith('INSERT INTO notifications')).toHaveLength(0);
  });

  it('auto-accepts a crossed request in the transaction and notifies friend_accepted', async () => {
    state.pending = [{ id: NEW_ID, requester_id: OTHER_USER_ID }];
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toMatchObject({ id: NEW_ID, status: 'accepted' });

    const txSqls = client.query.mock.calls.map(([sql]) => String(sql));
    expect(txSqls.some((s) => s.startsWith("UPDATE friend_requests SET status = 'accepted'"))).toBe(true);
    expect(txSqls.some((s) => s.startsWith('INSERT INTO friendships'))).toBe(true);
    expect(callsWith('INSERT INTO friend_requests')).toHaveLength(0);
    const [notification] = notificationInserts(allCalls());
    expect(notification.slice(0, 3)).toEqual([OTHER_USER_ID, 'friend_accepted', USER_ID]);
  });

  it('answers 429 friend_request_cooldown within 30 days of a rejection', async () => {
    state.lastAnswered = { in_cooldown: true, retry_after: new Date('2026-12-15T09:00:00Z') };
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(429);
    expect((await res.json()).details).toEqual({
      reason: 'friend_request_cooldown',
      retryAfter: '2026-12-15T09:00:00.000Z',
    });
    expect(callsWith('AS in_cooldown')[0][1]).toEqual([USER_ID, OTHER_USER_ID, 30]);
    expect(callsWith('INSERT INTO friend_requests')).toHaveLength(0);
  });

  it('allows asking again once the cooldown is over', async () => {
    state.lastAnswered = { in_cooldown: false, retry_after: new Date('2026-10-01T09:00:00Z') };
    expect((await send({ userId: OTHER_USER_ID })).status).toBe(201);
  });

  it('never leaks database errors', async () => {
    mockedTransaction.mockRejectedValueOnce(new Error('relation "friend_requests" does not exist'));
    const res = await send({ userId: OTHER_USER_ID });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Internal server error' });
  });
});

describe('PATCH /api/private/friend-requests/:requestId', () => {
  const answer = (action: unknown, requestId = REQUEST_ID) =>
    PATCH(req(`/api/private/friend-requests/${requestId}`, 'PATCH', { action }), routeParams({ requestId }));
  const pendingFromOther = () => ({
    id: REQUEST_ID,
    requester_id: OTHER_USER_ID,
    addressee_id: USER_ID,
    status: 'pending',
    responded_at: null,
  });

  it('accepts: marks the request and creates the friendship in one transaction, then notifies', async () => {
    state.request = pendingFromOther();
    const res = await answer('accept');
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      id: REQUEST_ID,
      status: 'accepted',
      respondedAt: '2026-11-20T10:00:00.000Z',
    });
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
    const txSqls = client.query.mock.calls.map(([sql]) => String(sql));
    expect(txSqls.some((s) => s.includes('FOR UPDATE'))).toBe(true);
    const update = client.query.mock.calls.find(([sql]) => String(sql).startsWith('UPDATE friend_requests'))!;
    expect(update[1]).toEqual([REQUEST_ID, 'accepted']);
    const friendship = client.query.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO friendships'))!;
    expect(friendship[1]).toEqual([USER_ID, OTHER_USER_ID]);
    const [notification] = notificationInserts(allCalls());
    expect(notification.slice(0, 5)).toEqual([OTHER_USER_ID, 'friend_accepted', USER_ID, 'friend_request', REQUEST_ID]);
  });

  it('rejects silently (no friendship, no notification)', async () => {
    state.request = pendingFromOther();
    const res = await answer('reject');
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe('rejected');
    expect(callsWith('INSERT INTO friendships')).toHaveLength(0);
    expect(callsWith('INSERT INTO notifications')).toHaveLength(0);
  });

  it('only the addressee can answer; strangers get 404', async () => {
    state.request = { ...pendingFromOther(), requester_id: USER_ID, addressee_id: OTHER_USER_ID };
    let res = await answer('accept');
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'not_addressee' });

    state.request = { ...pendingFromOther(), addressee_id: '99999999-9999-4999-8999-999999999999' };
    res = await answer('accept');
    expect(res.status).toBe(404);
    state.request = null;
    expect((await answer('accept')).status).toBe(404);
    expect(callsWith('INSERT INTO friendships')).toHaveLength(0);
  });

  it('repeating the same answer is 200 without side effects; a different one is 409', async () => {
    state.request = { ...pendingFromOther(), status: 'accepted', responded_at: created };
    let res = await answer('accept');
    expect(res.status).toBe(200);
    expect(callsWith('UPDATE friend_requests')).toHaveLength(0);
    expect(callsWith('INSERT INTO notifications')).toHaveLength(0);

    res = await answer('reject');
    expect(res.status).toBe(409);
    expect((await res.json()).details).toEqual({ reason: 'not_pending', status: 'accepted' });
  });

  it('does not accept across a block', async () => {
    state.request = pendingFromOther();
    state.blocked = true;
    expect((await answer('accept')).status).toBe(404);
    expect(callsWith('INSERT INTO friendships')).toHaveLength(0);
  });

  it('validates the id and the action', async () => {
    let res = await answer('accept', 'not-a-uuid');
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'requestId' });
    for (const action of [undefined, 'block', 1]) {
      res = await answer(action);
      expect(res.status).toBe(400);
      expect((await res.json()).details).toEqual({ field: 'action' });
    }
    expect(mockedTransaction).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/private/friend-requests/:requestId', () => {
  const cancel = (requestId = REQUEST_ID) =>
    DELETE(req(`/api/private/friend-requests/${requestId}`, 'DELETE'), routeParams({ requestId }));

  it('cancels my pending request and removes its notification', async () => {
    state.cancelled = 1;
    const res = await cancel();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ id: REQUEST_ID, cancelled: true });
    const [sql, params] = callsWith('DELETE FROM friend_requests')[0];
    expect(sql).toContain("requester_id = $2 AND status = 'pending'");
    expect(params).toEqual([REQUEST_ID, USER_ID]);
    expect(callsWith('DELETE FROM notifications')[0][1]).toEqual([REQUEST_ID]);
  });

  it('is idempotent: deleting twice answers 200 cancelled:false', async () => {
    const res = await cancel();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ id: REQUEST_ID, cancelled: false });
  });

  it('answers 409 when it was already answered, 400 for a bad id', async () => {
    state.request = { id: REQUEST_ID, requester_id: USER_ID, addressee_id: OTHER_USER_ID, status: 'accepted', responded_at: created };
    expect((await cancel()).status).toBe(409);
    expect((await cancel('x')).status).toBe(400);
  });
});

describe('GET /api/private/friend-requests/count', () => {
  it('counts pending received requests from active, non-blocked people', async () => {
    state.count = '3';
    const res = await COUNT(req('/api/private/friend-requests/count'), noParams);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ received: 3 });
    const [sql, params] = callsWith('SELECT COUNT(*) AS count')[0];
    expect(sql).toContain("fr.status = 'pending'");
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM blocked_users bu');
    expect(params).toEqual([USER_ID]);
  });
});
