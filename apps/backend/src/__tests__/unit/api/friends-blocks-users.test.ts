import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET as FRIENDS } from '@/app/api/private/friends/route';
import { DELETE as UNFRIEND } from '@/app/api/private/friends/[userId]/route';
import { GET as BLOCKS, POST as BLOCK } from '@/app/api/private/blocks/route';
import { DELETE as UNBLOCK } from '@/app/api/private/blocks/[userId]/route';
import { GET as USERS } from '@/app/api/private/users/route';
import { GET as OVERVIEW } from '@/app/api/private/users/[userId]/overview/route';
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
  THIRD_USER_ID,
  USER_ID,
} from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };
const since = new Date('2026-11-01T08:00:00Z');

interface State {
  profiles: Record<string, boolean>;
  blocked: boolean;
  friends: boolean;
  relation: Record<string, unknown>;
  listRows: unknown[];
  overview: Record<string, unknown> | null;
  activityRows: unknown[];
  rowCount: number;
}
let state: State;

const handler = (sql: string) => {
  if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] };
  if (sql.includes('FROM profiles WHERE user_id = ANY')) {
    return {
      rows: Object.entries(state.profiles).map(([user_id, is_active]) => ({ user_id, is_active })),
    };
  }
  if (sql.startsWith('SELECT 1 FROM blocked_users')) return { rows: state.blocked ? [{}] : [] };
  if (sql.startsWith('SELECT 1 FROM friendships')) return { rows: state.friends ? [{}] : [] };
  if (sql.includes('AS blocked_by_me')) return { rows: [state.relation] };
  if (sql.includes('AS friends_count')) return { rows: state.overview ? [state.overview] : [] };
  if (sql.includes('/* user:activity */')) {
    return { rows: sql.includes("IN ('scheduled', 'in_progress')") ? state.activityRows : [] };
  }
  if (sql.includes('FROM friendships f') || sql.includes('FROM blocked_users b') || sql.includes('AS is_friend')) {
    return { rows: state.listRows };
  }
  if (sql.startsWith('DELETE FROM')) return { rowCount: state.rowCount };
  return undefined;
};

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });

const noRelation = {
  blocked_by_me: false,
  blocked_me: false,
  friends: false,
  incoming_id: null,
  outgoing_id: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  state = {
    profiles: { [USER_ID]: true, [OTHER_USER_ID]: true },
    blocked: false,
    friends: false,
    relation: { ...noRelation },
    listRows: [],
    overview: null,
    activityRows: [],
    rowCount: 1,
  };
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

it('every handler answers 401 without a token', async () => {
  const user = routeParams({ userId: OTHER_USER_ID });
  const responses = await Promise.all([
    FRIENDS(req('/api/private/friends', 'GET', undefined, false), noParams),
    UNFRIEND(req('/x', 'DELETE', undefined, false), user),
    BLOCKS(req('/api/private/blocks', 'GET', undefined, false), noParams),
    BLOCK(req('/api/private/blocks', 'POST', { userId: OTHER_USER_ID }, false), noParams),
    UNBLOCK(req('/x', 'DELETE', undefined, false), user),
    USERS(req('/api/private/users', 'GET', undefined, false), noParams),
    OVERVIEW(req('/x', 'GET', undefined, false), user),
  ]);
  expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401, 401]);
  expect(mockedTransaction).not.toHaveBeenCalled();
});

describe('GET /api/private/friends', () => {
  const friendRows = ['Ana', 'Bea', 'Cris'].map((name, i) => ({
    friends_since: since,
    ...summaryRow(`0000000${i}-0000-4000-8000-000000000000`, name),
  }));

  it('lists my friends by name with a name cursor, block-filtered', async () => {
    state.listRows = friendRows;
    const res = await FRIENDS(req('/api/private/friends?limit=2&q=Ána'), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items.map((f: { name: string }) => f.name)).toEqual(['Ana', 'Bea']);
    expect(data.items[0].friendsSince).toBe('2026-11-01T08:00:00.000Z');
    expect(data.nextCursor).toBe(encodeCursor({ k: 'Bea', id: friendRows[1].user_id }));

    const [sql, params] = callsWith('FROM friendships f')[0];
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM blocked_users bu');
    expect(sql).toContain('unaccent(p.name)');
    expect(params).toEqual([USER_ID, USER_ID, '%ana%', null, null, 3]);
  });

  it("shows a friend's friends, but 403 for strangers and 404 when blocked or inactive", async () => {
    const url = `/api/private/friends?userId=${OTHER_USER_ID}`;
    state.friends = true;
    let res = await FRIENDS(req(url), noParams);
    expect(res.status).toBe(200);
    expect(callsWith('FROM friendships f')[0][1].slice(0, 2)).toEqual([USER_ID, OTHER_USER_ID]);

    state.friends = false;
    res = await FRIENDS(req(url), noParams);
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'not_friends' });

    state.blocked = true;
    res = await FRIENDS(req(url), noParams);
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'user_not_available' });

    state.blocked = false;
    state.profiles[OTHER_USER_ID] = false;
    expect((await FRIENDS(req(url), noParams)).status).toBe(404);
  });

  it('validates userId, q and cursor', async () => {
    expect((await FRIENDS(req('/api/private/friends?userId=me'), noParams)).status).toBe(400);
    expect((await FRIENDS(req(`/api/private/friends?q=${'a'.repeat(101)}`), noParams)).status).toBe(400);
    const res = await FRIENDS(req('/api/private/friends?cursor=%%%'), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'cursor' });
  });
});

describe('DELETE /api/private/friends/:userId', () => {
  const unfriend = (userId = OTHER_USER_ID) =>
    UNFRIEND(req(`/api/private/friends/${userId}`, 'DELETE'), routeParams({ userId }));

  it('removes both directions and is idempotent', async () => {
    let res = await unfriend();
    expect((await res.json()).data).toEqual({ userId: OTHER_USER_ID, removed: true });
    const [sql, params] = callsWith('DELETE FROM friendships')[0];
    expect(sql).toContain('(user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)');
    expect(params).toEqual([USER_ID, OTHER_USER_ID]);

    state.rowCount = 0;
    res = await unfriend();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ userId: OTHER_USER_ID, removed: false });
  });

  it('rejects a bad id and myself', async () => {
    expect((await unfriend('x')).status).toBe(400);
    expect((await unfriend(USER_ID)).status).toBe(400);
  });
});

describe('POST /api/private/blocks', () => {
  const block = (body: unknown) => BLOCK(req('/api/private/blocks', 'POST', body), noParams);

  it('in one transaction removes the friendship and pending requests, then blocks', async () => {
    const res = await block({ userId: OTHER_USER_ID });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ userId: OTHER_USER_ID, blocked: true });
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
    const sqls = client.query.mock.calls.map(([sql]) => String(sql));
    const at = (fragment: string) => sqls.findIndex((s) => s.includes(fragment));
    expect(at('pg_advisory_xact_lock')).toBe(0);
    expect(at('DELETE FROM friendships')).toBeGreaterThan(0);
    expect(at('DELETE FROM friend_requests')).toBeGreaterThan(at('DELETE FROM friendships'));
    expect(at('INSERT INTO blocked_users')).toBeGreaterThan(at('DELETE FROM friend_requests'));
    expect(mockedQuery.mock.calls.some(([sql]) => String(sql).includes('blocked_users (blocker_id'))).toBe(false);
  });

  it('is idempotent: blocking twice answers 200 both times', async () => {
    expect((await block({ userId: OTHER_USER_ID })).status).toBe(200);
    expect((await block({ userId: OTHER_USER_ID })).status).toBe(200);
    for (const [sql] of callsWith('INSERT INTO blocked_users')) {
      expect(sql).toContain('ON CONFLICT (blocker_id, blocked_id) DO NOTHING');
    }
  });

  it('validates the body, rejects myself, unknown users and a missing own profile', async () => {
    expect((await block({ userId: 'x' })).status).toBe(400);
    expect((await block({ userId: USER_ID })).status).toBe(400);

    delete state.profiles[OTHER_USER_ID];
    expect((await block({ userId: OTHER_USER_ID })).status).toBe(404);

    delete state.profiles[USER_ID];
    expect((await block({ userId: OTHER_USER_ID })).status).toBe(403);
    expect(callsWith('INSERT INTO blocked_users')).toHaveLength(0);
  });
});

describe('GET /api/private/blocks and DELETE /api/private/blocks/:userId', () => {
  it('lists the people I blocked, newest first', async () => {
    state.listRows = [{ blocked_at: since, cursor_k: '2026-11-01T08:00:00.000000Z', ...summaryRow(OTHER_USER_ID, 'Luis') }];
    const res = await BLOCKS(req('/api/private/blocks'), noParams);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      items: [expect.objectContaining({ userId: OTHER_USER_ID, blockedAt: '2026-11-01T08:00:00.000Z' })],
      nextCursor: null,
    });
    expect(callsWith('FROM blocked_users b')[0][1]).toEqual([USER_ID, null, null, 21]);
    expect((await BLOCKS(req('/api/private/blocks?cursor=bad'), noParams)).status).toBe(400);
  });

  it('unblocks by path param, idempotently', async () => {
    const unblock = () =>
      UNBLOCK(req(`/api/private/blocks/${OTHER_USER_ID}`, 'DELETE'), routeParams({ userId: OTHER_USER_ID }));
    let res = await unblock();
    expect((await res.json()).data).toEqual({ userId: OTHER_USER_ID, blocked: false, wasBlocked: true });
    expect(callsWith('DELETE FROM blocked_users')[0][1]).toEqual([USER_ID, OTHER_USER_ID]);

    state.rowCount = 0;
    res = await unblock();
    expect(res.status).toBe(200);
    expect((await res.json()).data.wasBlocked).toBe(false);

    const bad = await UNBLOCK(req('/api/private/blocks/x', 'DELETE'), routeParams({ userId: 'x' }));
    expect(bad.status).toBe(400);
  });
});

describe('GET /api/private/users', () => {
  it('searches by name, sport and town, excluding me and blocks, with relationships', async () => {
    state.listRows = [
      { ...summaryRow(OTHER_USER_ID, 'Luis'), is_friend: true, incoming: false, outgoing: false },
      { ...summaryRow(THIRD_USER_ID, 'Marta'), is_friend: false, incoming: false, outgoing: true },
    ];
    const res = await USERS(req('/api/private/users?q=lu&sport=trail&municipalityId=36057'), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items.map((u: { relationship: string }) => u.relationship)).toEqual(['friends', 'pending_outgoing']);
    expect(data.nextCursor).toBeNull();

    const [sql, params] = callsWith('AS is_friend')[0];
    expect(sql).toContain('p.user_id <> $1');
    expect(sql).toContain('p.is_active');
    expect(sql).toContain('p.deleted_at IS NULL');
    expect(sql).toContain('p.show_in_people');
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM blocked_users bu');
    expect(params).toEqual([USER_ID, '%lu%', 'trail', '36057', null, null, 21]);
  });

  it('validates every filter', async () => {
    for (const [qs, field] of [
      ['sport=chess', 'sport'],
      ['municipalityId=Vigo', 'municipalityId'],
      [`q=${'x'.repeat(101)}`, 'q'],
      ['cursor=zzz', 'cursor'],
    ]) {
      const res = await USERS(req(`/api/private/users?${qs}`), noParams);
      expect(res.status).toBe(400);
      expect((await res.json()).details).toEqual({ field });
    }
  });
});

describe('GET /api/private/users/:userId/overview', () => {
  const overviewRow = {
    ...summaryRow(OTHER_USER_ID, 'Luis'),
    bio: 'Trail por el Galiñeiro',
    created_at: since,
    friends_count: '4',
    profile_visibility: 'public',
    activity_visibility: 'public',
    sports: [{ sport: 'trail', level: 'advanced', discipline_slugs: ['mountain'], pace_sec_per_km: 360, is_primary: true }],
  };
  const overview = (userId = OTHER_USER_ID) =>
    OVERVIEW(req(`/api/private/users/${userId}/overview`), routeParams({ userId }));

  it('returns the public profile with counts and relationship (never email)', async () => {
    state.overview = overviewRow;
    state.relation = { ...noRelation, incoming_id: REQUEST_ID };
    const res = await overview();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toEqual({
      userId: OTHER_USER_ID,
      name: 'Luis',
      avatarPathBase: null,
      municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
      primarySport: 'trail',
      bio: 'Trail por el Galiñeiro',
      sports: [{ sport: 'trail', level: 'advanced', disciplines: ['mountain'], paceSecPerKm: 360, isPrimary: true }],
      counts: { friends: 4 },
      memberSince: '2026-11-01T08:00:00.000Z',
      relationship: 'pending_incoming',
      requestId: REQUEST_ID,
      restricted: false,
      activity: { upcoming: [], recent: [] },
    });
    expect(callsWith('AS friends_count')[0][0]).toContain('p.is_active');
    expect(callsWith('AS friends_count')[0][0]).toContain('p.deleted_at IS NULL');
  });

  it.each([
    [{ friends: true }, 'friends', null],
    [{ outgoing_id: REQUEST_ID }, 'pending_outgoing', REQUEST_ID],
    [{}, 'none', null],
  ])('relationship %o → %s', async (relation, relationship, requestId) => {
    state.overview = overviewRow;
    state.relation = { ...noRelation, ...relation };
    const { data } = await (await overview()).json();
    expect(data).toMatchObject({ relationship, requestId });
  });

  it('answers self for my own id without querying the relationship', async () => {
    state.overview = { ...overviewRow, user_id: USER_ID };
    const { data } = await (await overview(USER_ID)).json();
    expect(data.relationship).toBe('self');
    expect(callsWith('AS blocked_by_me')).toHaveLength(0);
  });

  it('hides people who blocked me behind 404 user_not_available', async () => {
    state.overview = overviewRow;
    state.relation = { ...noRelation, blocked_me: true };
    const res = await overview();
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'user_not_available' });
    expect(callsWith('AS friends_count')).toHaveLength(0);
  });

  it('returns a minimal profile when I blocked them, so I can unblock', async () => {
    state.overview = overviewRow;
    state.relation = { ...noRelation, blocked_by_me: true, blocked_me: true };
    const { data } = await (await overview()).json();
    expect(data).toMatchObject({
      relationship: 'blocked_by_me',
      bio: null,
      sports: [],
      counts: null,
      name: 'Luis',
      restricted: false,
      activity: null,
    });
    expect(callsWith('/* user:activity */')).toHaveLength(0);
  });

  describe('privacy', () => {
    const meetupRow = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      slug: 'trail-galineiro',
      sport: 'trail',
      discipline: null,
      title: 'Trail Galiñeiro',
      starts_at: new Date('2026-12-10T08:00:00Z'),
      timezone: 'Europe/Madrid',
      municipality_id: '36057',
      municipality_name: 'Vigo',
      province_name: 'Pontevedra',
      group_id: null,
      group_slug: null,
      group_name: null,
      group_active: null,
      level: null,
      pace_min_sec_per_km: null,
      pace_max_sec_per_km: null,
      distance_km: '12.5',
      elevation_gain_m: 600,
      estimated_minutes: null,
      visibility: 'public',
      status: 'scheduled',
      max_participants: 20,
      main_image_path_base: null,
      created_by: THIRD_USER_ID,
      organizer_name: 'Marta',
      signed_up_count: '3',
      waitlisted_count: '0',
      guests_count: '0',
      my_status: null,
    };

    it('a friends-only profile seen by a non-friend is restricted: name, avatar, town and sports only', async () => {
      state.overview = { ...overviewRow, profile_visibility: 'friends' };
      const { data } = await (await overview()).json();
      expect(data).toMatchObject({
        name: 'Luis',
        municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
        sports: [expect.objectContaining({ sport: 'trail' })],
        bio: null,
        counts: null,
        restricted: true,
        activity: null,
        relationship: 'none',
      });
      expect(callsWith('/* user:activity */')).toHaveLength(0);
    });

    it('a friend sees the full friends-only profile and its activity', async () => {
      state.overview = { ...overviewRow, profile_visibility: 'friends', activity_visibility: 'friends' };
      state.relation = { ...noRelation, friends: true };
      state.activityRows = [meetupRow];
      const { data } = await (await overview()).json();
      expect(data).toMatchObject({ restricted: false, bio: 'Trail por el Galiñeiro', counts: { friends: 4 } });
      expect(data.activity.recent).toEqual([]);
      expect(data.activity.upcoming).toEqual([
        expect.objectContaining({ id: meetupRow.id, title: 'Trail Galiñeiro', distanceKm: 12.5, isOrganizer: false }),
      ]);
      const [sql, params] = callsWith('/* user:activity */')[0];
      expect(params).toEqual([USER_ID, OTHER_USER_ID, 5]);
      expect(sql).toContain("ap.status = 'signed_up'");
      expect(sql).toContain('NOT EXISTS (SELECT 1 FROM blocked_users bu'); // usual meetup visibility
    });

    it.each([
      ['friends', 'none', null],
      ['private', 'friends', null],
      ['public', 'none', { upcoming: [], recent: [] }],
      ['friends', 'friends', { upcoming: [], recent: [] }],
    ])('activity_visibility %s seen by relationship %s', async (activity, relation, expected) => {
      state.overview = { ...overviewRow, activity_visibility: activity };
      state.relation = { ...noRelation, friends: relation === 'friends' };
      const { data } = await (await overview()).json();
      expect(data.restricted).toBe(false);
      expect(data.activity).toEqual(expected);
      expect(callsWith('/* user:activity */')).toHaveLength(expected ? 2 : 0);
    });

    it('my own private profile and activity are always visible to me', async () => {
      state.overview = { ...overviewRow, user_id: USER_ID, profile_visibility: 'friends', activity_visibility: 'private' };
      const { data } = await (await overview(USER_ID)).json();
      expect(data).toMatchObject({ relationship: 'self', restricted: false, bio: 'Trail por el Galiñeiro' });
      expect(data.activity).toEqual({ upcoming: [], recent: [] });
    });
  });

  it('answers 404 for missing or inactive users and 400 for a bad id', async () => {
    state.overview = null;
    expect((await overview()).status).toBe(404);
    expect((await overview('nope')).status).toBe(400);
  });
});
