import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET as SEARCH } from '@/app/api/private/groups/route';
import { GET as OVERVIEW } from '@/app/api/private/groups/[id]/overview/route';
import { DELETE as LEAVE, GET as MEMBERS, POST as JOIN } from '@/app/api/private/groups/[id]/members/route';
import { DELETE as REMOVE, PATCH as MANAGE } from '@/app/api/private/groups/[id]/members/[userId]/route';
import { GET as PUBLIC_SEARCH } from '@/app/api/public/groups/route';
import { GET as PUBLIC_DETAIL } from '@/app/api/public/groups/[slug]/route';
import { encodeCursor } from '@/lib/pagination';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  municipalityRow,
  noParams,
  OTHER_USER_ID,
  routeParams,
  THIRD_USER_ID,
  USER_ID,
  notificationInserts,
} from '../../helpers';
import { GROUP_ID, groupRow, INVITATION_ID, memberRow, newWorld, worldHandler, type World } from '../../group-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

let world: World;
/** Extra answers for list / detail statements, tried before the world. */
let extra: (sql: string, params: unknown[]) => { rows?: unknown[]; rowCount?: number } | undefined;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const notifications = () => notificationInserts(allCalls());

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });
const groupParams = (extraParams: Record<string, string> = {}) => routeParams({ id: GROUP_ID, ...extraParams });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  world = newWorld({ profiles: { [USER_ID]: true, [OTHER_USER_ID]: true, [THIRD_USER_ID]: true } });
  extra = () => undefined;
  const handler = (sql: string, params: unknown[]) => extra(sql, params) ?? worldHandler(world)(sql, params);
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

describe('auth', () => {
  it('answers 401 without a token on every private handler', async () => {
    const p = groupParams({ userId: OTHER_USER_ID });
    const anon = (method = 'GET', body?: unknown) => req('/x', method, body, false);
    expect((await SEARCH(anon(), noParams)).status).toBe(401);
    expect((await OVERVIEW(anon(), p)).status).toBe(401);
    expect((await MEMBERS(anon(), p)).status).toBe(401);
    expect((await JOIN(anon('POST'), p)).status).toBe(401);
    expect((await LEAVE(anon('DELETE'), p)).status).toBe(401);
    expect((await MANAGE(anon('PATCH', { action: 'approve' }), p)).status).toBe(401);
    expect((await REMOVE(anon('DELETE'), p)).status).toBe(401);
    expect(mockedTransaction).not.toHaveBeenCalled();
  });
});

// ── Search ─────────────────────────────────────────────────────────────────────

describe('GET /api/private/groups', () => {
  const searchCall = () => callsWith('ORDER BY g.name, g.id')[0];

  it('returns summaries with my membership and passes filters as parameters', async () => {
    extra = (sql) =>
      sql.includes('ORDER BY g.name, g.id') ? { rows: [groupRow({ my_status: 'active', my_role: 'admin' })] } : undefined;
    const res = await SEARCH(req("/api/private/groups?q=Vigo'--&sport=trail&discipline=ultra&level=beginner&provinceCode=36"), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items[0]).toEqual({
      id: GROUP_ID,
      slug: 'trail-vigo',
      name: 'Trail Vigo',
      type: 'local',
      visibility: 'public',
      joinPolicy: 'open',
      municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
      sports: [{ sport: 'trail', levels: ['beginner'], disciplines: ['ultra'], isPrimary: true }],
      memberCount: 3,
      mainImagePathBase: null,
      membership: { status: 'active', role: 'admin' },
      distanceKm: null,
    });
    const [sql, params] = searchCall();
    expect(sql).not.toContain('Vigo');
    expect(params.slice(0, 8)).toEqual([USER_ID, '%vigo%', 'trail', 'ultra', 'beginner', null, '36', null]);
    expect(params[11]).toBe(false);
    expect(sql).toContain("vi.status = 'pending'");
  });

  it('mine=true only returns my active groups', async () => {
    await SEARCH(req('/api/private/groups?mine=true'), noParams);
    const [sql, params] = searchCall();
    expect(sql).toContain("me.status = 'active'");
    expect(params[11]).toBe(true);
  });

  it('near filter: towns within the radius go as a parameter and distances come back', async () => {
    extra = (sql) => {
      if (sql.includes('FROM municipalities WHERE id = $1')) return { rows: [municipalityRow()] };
      if (sql.includes('latitude BETWEEN')) {
        return {
          rows: [
            municipalityRow(),
            municipalityRow({ id: '36038', name: 'Pontevedra', latitude: '42.431', longitude: '-8.644' }),
            municipalityRow({ id: '28079', name: 'Madrid', latitude: '40.4168', longitude: '-3.7038' }),
          ],
        };
      }
      if (sql.includes('ORDER BY g.name, g.id')) return { rows: [groupRow({ municipality_id: '36038' })] };
      return undefined;
    };
    const res = await SEARCH(req('/api/private/groups?near=36057&radiusKm=30'), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items[0].distanceKm).toBeGreaterThan(20);
    expect(data.items[0].distanceKm).toBeLessThan(30);
    const towns = searchCall()[1][7] as string[];
    expect(towns.sort()).toEqual(['36038', '36057']);
  });

  it.each([
    ['sport=padel', 'sport'],
    ['sport=running&discipline=ultra', 'discipline'],
    ['discipline=nope', 'discipline'],
    ['level=pro', 'level'],
    ['municipalityId=Vigo', 'municipalityId'],
    ['provinceCode=99', 'provinceCode'],
    ['mine=yes', 'mine'],
    ['radiusKm=10', 'near'],
    ['near=36057&radiusKm=500', 'radiusKm'],
    ['near=36057&radiusKm=abc', 'radiusKm'],
    ['near=abc', 'near'],
    ['cursor=bad!', 'cursor'],
    [`q=${'x'.repeat(101)}`, 'q'],
  ])('400 for %s', async (qs, field) => {
    const res = await SEARCH(req(`/api/private/groups?${qs}`), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field });
  });

  it('400 when the near town does not exist', async () => {
    const res = await SEARCH(req('/api/private/groups?near=99999'), noParams);
    expect((await res.json()).details).toEqual({ field: 'near' });
  });

  it('paginates with a name cursor', async () => {
    const rows = ['A', 'B', 'C'].map((n, i) => groupRow({ id: `0000000${i}-0000-4000-8000-000000000000`, name: n }));
    extra = (sql) => (sql.includes('ORDER BY g.name, g.id') ? { rows } : undefined);
    const { data } = await (await SEARCH(req('/api/private/groups?limit=2'), noParams)).json();
    expect(data.items).toHaveLength(2);
    expect(data.nextCursor).toBe(encodeCursor({ k: 'B', id: rows[1].id }));
  });
});

describe('sort=members', () => {
  const MEMBERS_ORDER = 'ORDER BY g.member_count DESC, g.name, g.id';
  const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'];
  // The fake returns the rows in the order the SQL would (most members first, then name).
  const rows = [
    groupRow({ id: ids[0], name: 'Zeta Trail', member_count: 40 }),
    groupRow({ id: ids[1], name: 'Alfa Run', member_count: 12 }),
    groupRow({ id: ids[2], name: 'Beta Run', member_count: 12 }),
  ];
  const membersCall = () => callsWith(MEMBERS_ORDER)[0];

  it('orders by member_count DESC, name, id and keeps the default name sort', async () => {
    extra = (sql) => (sql.includes(MEMBERS_ORDER) ? { rows } : undefined);
    const res = await SEARCH(req('/api/private/groups?sort=members'), noParams);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.items.map((g: { memberCount: number }) => g.memberCount)).toEqual([40, 12, 12]);
    expect(data.nextCursor).toBeNull();
    const [sql, params] = membersCall();
    expect(sql).not.toContain('ORDER BY g.name, g.id');
    // No cursor: name, id and count go as NULL parameters.
    expect(params.slice(8, 10)).toEqual([null, null]);
    expect(params[12]).toBeNull();
    expect(params[11]).toBe(false); // mine keeps its position

    vi.clearAllMocks();
    await SEARCH(req('/api/private/groups?sort=name'), noParams);
    expect(callsWith('ORDER BY g.name, g.id')).toHaveLength(1);
    expect(callsWith(MEMBERS_ORDER)).toHaveLength(0);
  });

  it('cursor round-trip: the next page starts after (count, name, id), all as parameters', async () => {
    extra = (sql) => (sql.includes(MEMBERS_ORDER) ? { rows } : undefined);
    const first = (await (await SEARCH(req('/api/private/groups?sort=members&limit=2'), noParams)).json()).data;
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe(encodeCursor({ k: '12:Alfa Run', id: ids[1], s: 'members' }));

    vi.clearAllMocks();
    extra = (sql) => (sql.includes(MEMBERS_ORDER) ? { rows: [rows[2]] } : undefined);
    const res = await SEARCH(req(`/api/private/groups?sort=members&limit=2&cursor=${first.nextCursor}`), noParams);
    expect(res.status).toBe(200);
    const second = (await res.json()).data;
    expect(second.items.map((g: { id: string }) => g.id)).toEqual([ids[2]]);
    expect(second.nextCursor).toBeNull();
    const [sql, params] = membersCall();
    expect(params.slice(8, 11)).toEqual(['Alfa Run', ids[1], 3]);
    expect(params[12]).toBe(12);
    expect(sql).toContain('g.member_count < $13::int');
    expect(sql).toContain('(g.member_count = $13::int AND (g.name, g.id) > ($9::text, $10::uuid))');
    expect(sql).not.toContain('Alfa Run');
  });

  it('public tier: the count is the 12th parameter (no mine)', async () => {
    const cursor = encodeCursor({ k: '7:Run: Vigo', id: ids[0], s: 'members' });
    const res = await PUBLIC_SEARCH(req(`/api/public/groups?sort=members&cursor=${cursor}`, 'GET', undefined, false));
    expect(res.status).toBe(200);
    const [sql, params] = membersCall();
    expect(params).toHaveLength(12);
    expect(params.slice(8, 10)).toEqual(['Run: Vigo', ids[0]]);
    expect(params[11]).toBe(7);
    expect(sql).toContain('$12::int');
  });

  it('a cursor from one sort is rejected (400 cursor) by the other', async () => {
    const nameCursor = encodeCursor({ k: 'Alfa Run', id: ids[1] });
    const membersCursor = encodeCursor({ k: '12:Alfa Run', id: ids[1], s: 'members' });
    for (const url of [
      `/api/private/groups?sort=members&cursor=${nameCursor}`,
      `/api/private/groups?sort=name&cursor=${membersCursor}`,
      `/api/private/groups?cursor=${membersCursor}`,
      `/api/private/groups?sort=members&cursor=${encodeCursor({ k: 'Alfa Run', id: ids[1], s: 'members' })}`,
      `/api/private/groups?sort=members&cursor=${encodeCursor({ k: '12:x', id: ids[1], s: 'rating' })}`,
    ]) {
      const res = await SEARCH(req(url), noParams);
      expect(res.status).toBe(400);
      expect((await res.json()).details).toEqual({ field: 'cursor' });
    }
    const pub = await PUBLIC_SEARCH(req(`/api/public/groups?cursor=${membersCursor}`, 'GET', undefined, false));
    expect((await pub.json()).details).toEqual({ field: 'cursor' });
    expect(callsWith('FROM groups g')).toHaveLength(0);
  });

  it('400 sort for an unknown value', async () => {
    for (const res of [
      await SEARCH(req('/api/private/groups?sort=rating'), noParams),
      await PUBLIC_SEARCH(req('/api/public/groups?sort=MEMBERS', 'GET', undefined, false)),
    ]) {
      expect(res.status).toBe(400);
      expect((await res.json()).details).toEqual({ field: 'sort' });
    }
  });
});

describe('public groups', () => {
  it('only lists public, active groups and never a membership', async () => {
    extra = (sql) => (sql.includes('ORDER BY g.name, g.id') ? { rows: [groupRow()] } : undefined);
    const res = await PUBLIC_SEARCH(req('/api/public/groups?sport=trail', 'GET', undefined, false));
    expect(res.status).toBe(200);
    expect((await res.json()).data.items[0].membership).toBeNull();
    const [sql, params] = callsWith('ORDER BY g.name, g.id')[0];
    expect(sql).toContain("g.visibility = 'public'");
    expect(sql).not.toContain('LEFT JOIN group_members me');
    expect(params[0]).toBeNull();
    expect(params).toHaveLength(11);
  });

  it('rejects mine=true', async () => {
    const res = await PUBLIC_SEARCH(req('/api/public/groups?mine=true', 'GET', undefined, false));
    expect(res.status).toBe(400);
  });

  it('detail: 200 with counts only, 404 for private / missing, 400 bad slug', async () => {
    let row: unknown = groupRow();
    extra = (sql) => (sql.includes('WHERE g.slug = $1 AND g.is_active') ? { rows: row ? [row] : [] } : undefined);
    const ok = await PUBLIC_DETAIL(req('/x', 'GET', undefined, false), { params: Promise.resolve({ slug: 'trail-vigo' }) });
    const body = await ok.json();
    expect(body.data.counts).toEqual({ members: 3 });
    expect(body.data.members).toBeUndefined();
    expect(callsWith("g.visibility = 'public'")[0][0]).toContain('g.is_active');
    row = null;
    expect((await PUBLIC_DETAIL(req('/x'), { params: Promise.resolve({ slug: 'private-one' }) })).status).toBe(404);
    expect((await PUBLIC_DETAIL(req('/x'), { params: Promise.resolve({ slug: "x' or 1=1" }) })).status).toBe(400);
  });
});

// ── Overview ───────────────────────────────────────────────────────────────────

describe('GET /api/private/groups/:id/overview', () => {
  const overviewRow = (overrides = {}) => ({
    ...groupRow(),
    pending_invitation_id: null,
    admins_count: '2',
    pending_count: '4',
    ...overrides,
  });

  it('404 when not visible (private, inactive or missing)', async () => {
    const res = await OVERVIEW(req('/x'), groupParams());
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'group_not_found' });
  });

  it('owner / admins see the pending count; members are block-filtered', async () => {
    world.rows.members = [memberRow(OTHER_USER_ID, 'Ana', 'owner'), memberRow(THIRD_USER_ID, 'Luis')];
    world.blocks.add(`${USER_ID}|${THIRD_USER_ID}`);
    extra = (sql) =>
      sql.includes('AS pending_count') ? { rows: [overviewRow({ my_status: 'active', my_role: 'admin' })] } : undefined;
    const { data } = await (await OVERVIEW(req('/x'), groupParams())).json();
    expect(data.counts).toEqual({ members: 3, admins: 2, pendingRequests: 4 });
    expect(data.members.map((m: { userId: string }) => m.userId)).toEqual([OTHER_USER_ID]);
    expect(data.members[0]).toMatchObject({ role: 'owner', status: 'active', name: 'Ana' });
    expect(callsWith('FROM group_members gm\n     JOIN profiles p')[0][0]).toContain('blocked_users');
  });

  it('plain members get pendingRequests null; accepts a slug', async () => {
    extra = (sql) =>
      sql.includes('AS pending_count') ? { rows: [overviewRow({ my_status: 'active', my_role: 'member' })] } : undefined;
    const { data } = await (await OVERVIEW(req('/x'), routeParams({ id: 'trail-vigo' }))).json();
    expect(data.counts.pendingRequests).toBeNull();
    const [sql, params] = callsWith('AS pending_count')[0];
    expect(sql).toContain('g.slug = $2');
    expect(params).toEqual([USER_ID, 'trail-vigo']);
  });

  it('400 for an id that is neither a uuid nor a slug', async () => {
    expect((await OVERVIEW(req('/x'), routeParams({ id: 'Not A Slug' }))).status).toBe(400);
  });

  it('conversationId: the group chat for active members, null for everyone else', async () => {
    const CONVERSATION_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    let row = overviewRow({ my_status: 'active', my_role: 'member', conversation_id: CONVERSATION_ID });
    extra = (sql) => (sql.includes('AS pending_count') ? { rows: [row] } : undefined);
    let { data } = await (await OVERVIEW(req('/x'), groupParams())).json();
    expect(data.conversationId).toBe(CONVERSATION_ID);
    const [sql, params] = callsWith('AS pending_count')[0];
    expect(sql).toContain('cm.user_id = $1::uuid AND cm.left_at IS NULL');
    expect(sql).toContain('WHERE c.group_id = g.id');
    expect(params).toEqual([USER_ID, GROUP_ID]);

    // A pending member (or a stale chat row) never gets it; a public visitor has no chat row.
    row = overviewRow({ my_status: 'pending', my_role: 'member', conversation_id: CONVERSATION_ID });
    ({ data } = await (await OVERVIEW(req('/x'), groupParams())).json());
    expect(data.conversationId).toBeNull();
    row = overviewRow({ conversation_id: null });
    ({ data } = await (await OVERVIEW(req('/x'), groupParams())).json());
    expect(data.conversationId).toBeNull();
    row = overviewRow({ my_status: 'active', my_role: 'owner', conversation_id: null });
    ({ data } = await (await OVERVIEW(req('/x'), groupParams())).json());
    expect(data.conversationId).toBeNull();
  });
});

// ── Members list ───────────────────────────────────────────────────────────────

describe('GET /api/private/groups/:id/members', () => {
  it('pending requests are for owner / admins only', async () => {
    world.members[USER_ID] = { role: 'member', status: 'active' };
    const res = await MEMBERS(req('/x?status=pending'), groupParams());
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'not_group_manager' });
  });

  it('admins list pending requests', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.rows.members = [memberRow(OTHER_USER_ID, 'Ana', 'member', 'pending')];
    const res = await MEMBERS(req('/x?status=pending'), groupParams());
    expect(res.status).toBe(200);
    expect((await res.json()).data.items[0]).toMatchObject({ userId: OTHER_USER_ID, status: 'pending' });
  });

  it('404 for a private group I am not part of; 400 bad status', async () => {
    world.group!.visibility = 'private';
    expect((await MEMBERS(req('/x'), groupParams())).status).toBe(404);
    expect((await MEMBERS(req('/x?status=banned'), groupParams())).status).toBe(400);
  });

  it('hides members blocked either way', async () => {
    world.rows.members = [memberRow(OTHER_USER_ID, 'Ana', 'owner'), memberRow(THIRD_USER_ID, 'Luis')];
    world.blocks.add(`${OTHER_USER_ID}|${USER_ID}`);
    const { data } = await (await MEMBERS(req('/x'), groupParams())).json();
    expect(data.items.map((m: { userId: string }) => m.userId)).toEqual([THIRD_USER_ID]);
  });
});

// ── Join and leave ─────────────────────────────────────────────────────────────

describe('POST /api/private/groups/:id/members (join)', () => {
  it('open group → 201 active and member_count recomputed', async () => {
    const res = await JOIN(req('/x', 'POST'), groupParams());
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual({ groupId: GROUP_ID, membership: { status: 'active', role: 'member' } });
    expect(world.members[USER_ID]).toEqual({ role: 'member', status: 'active' });
    expect(callsWith('UPDATE groups SET member_count')).toHaveLength(1);
    expect(callsWith('FOR UPDATE')[0][0]).toContain('FROM groups');
    expect(notifications()).toHaveLength(0);
  });

  it('approval group → 201 pending and owner / admins notified, except one blocked with me', async () => {
    world.group!.join_policy = 'approval';
    world.members[OTHER_USER_ID] = { role: 'owner', status: 'active' };
    world.members[THIRD_USER_ID] = { role: 'admin', status: 'active' };
    world.blocks.add(`${THIRD_USER_ID}|${USER_ID}`);
    const res = await JOIN(req('/x', 'POST'), groupParams());
    expect(res.status).toBe(201);
    expect((await res.json()).data.membership).toEqual({ status: 'pending', role: 'member' });
    expect(world.members[USER_ID].status).toBe('pending');
    const sent = notifications();
    expect(sent).toHaveLength(1);
    expect(sent[0].slice(0, 6)).toEqual([
      OTHER_USER_ID,
      'group_join_request',
      USER_ID,
      'group',
      GROUP_ID,
      '/private/groups/trail-vigo?tab=requests',
    ]);
    expect(callsWith('UPDATE groups SET member_count')).toHaveLength(0);
  });

  it('is idempotent: an existing membership comes back with 200 and nothing is written', async () => {
    world.members[USER_ID] = { role: 'member', status: 'pending' };
    const res = await JOIN(req('/x', 'POST'), groupParams());
    expect(res.status).toBe(200);
    expect((await res.json()).data.membership).toEqual({ status: 'pending', role: 'member' });
    expect(callsWith('INSERT INTO group_members')).toHaveLength(0);
  });

  it('private group: 404 without invitation, accepted invitation with one', async () => {
    world.group!.visibility = 'private';
    world.group!.join_policy = 'approval';
    expect((await JOIN(req('/x', 'POST'), groupParams())).status).toBe(404);

    world.invitations[INVITATION_ID] = {
      id: INVITATION_ID,
      group_id: GROUP_ID,
      inviter_id: OTHER_USER_ID,
      invitee_id: USER_ID,
      status: 'pending',
      responded_at: null,
      group_active: true,
    };
    const res = await JOIN(req('/x', 'POST'), groupParams());
    expect(res.status).toBe(201);
    expect(world.members[USER_ID]).toEqual({ role: 'member', status: 'active' });
    expect(world.invitations[INVITATION_ID].status).toBe('accepted');
  });

  it('403 no_profile, 404 inactive group, 400 bad id', async () => {
    delete world.profiles[USER_ID];
    expect((await JOIN(req('/x', 'POST'), groupParams())).status).toBe(403);
    world.profiles[USER_ID] = true;
    world.group!.is_active = false;
    expect((await JOIN(req('/x', 'POST'), groupParams())).status).toBe(404);
    expect((await JOIN(req('/x', 'POST'), routeParams({ id: 'nope' }))).status).toBe(400);
  });
});

describe('DELETE /api/private/groups/:id/members (leave)', () => {
  it('a member leaves and the count is recomputed', async () => {
    world.members[USER_ID] = { role: 'member', status: 'active' };
    const res = await LEAVE(req('/x', 'DELETE'), groupParams());
    expect((await res.json()).data).toEqual({ groupId: GROUP_ID, left: true });
    expect(world.members[USER_ID]).toBeUndefined();
    expect(callsWith('UPDATE groups SET member_count')).toHaveLength(1);
  });

  it('cancelling a pending request deletes its notifications', async () => {
    world.members[USER_ID] = { role: 'member', status: 'pending' };
    await LEAVE(req('/x', 'DELETE'), groupParams());
    expect(callsWith("type = 'group_join_request'")[0][1]).toEqual([GROUP_ID, USER_ID]);
  });

  it('is idempotent when not a member', async () => {
    const res = await LEAVE(req('/x', 'DELETE'), groupParams());
    expect((await res.json()).data.left).toBe(false);
  });

  it('the owner must transfer first while other members exist', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    const res = await LEAVE(req('/x', 'DELETE'), groupParams());
    expect(res.status).toBe(409);
    expect((await res.json()).details).toEqual({ reason: 'owner_must_transfer' });
    expect(world.members[USER_ID]).toBeDefined();
  });

  it('the owner cannot leave as the only member either', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    const res = await LEAVE(req('/x', 'DELETE'), groupParams());
    expect(res.status).toBe(409);
    expect((await res.json()).details).toEqual({ reason: 'owner_cannot_leave' });
  });
});

// ── Managing members ───────────────────────────────────────────────────────────

describe('PATCH /api/private/groups/:id/members/:userId', () => {
  const manage = (action: unknown, target = OTHER_USER_ID) =>
    MANAGE(req('/x', 'PATCH', { action }), groupParams({ userId: target }));

  it('400 for an invalid action, user id or self', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    expect((await manage('ban')).status).toBe(400);
    expect((await MANAGE(req('/x', 'PATCH', { action: 'approve' }), groupParams({ userId: 'x' }))).status).toBe(400);
    const self = await manage('promote', USER_ID);
    expect(self.status).toBe(400);
    expect((await self.json()).details).toEqual({ reason: 'self' });
  });

  it('a plain member cannot manage anyone', async () => {
    world.members[USER_ID] = { role: 'member', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    const res = await manage('approve');
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'not_group_manager' });
  });

  it('an admin approves a pending request and the person is notified', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    const res = await manage('approve');
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      groupId: GROUP_ID,
      member: { userId: OTHER_USER_ID, role: 'member', status: 'active' },
      changed: true,
    });
    expect(world.members[OTHER_USER_ID].status).toBe('active');
    expect(callsWith('approved_by = $3')[0][1]).toEqual([GROUP_ID, OTHER_USER_ID, USER_ID]);
    expect(notifications()[0].slice(0, 2)).toEqual([OTHER_USER_ID, 'group_join_approved']);
  });

  it('approving an active member again is a silent no-op', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    const res = await manage('approve');
    expect((await res.json()).data.changed).toBe(false);
    expect(notifications()).toHaveLength(0);
  });

  it('reject: pending → deleted (silent); active → 409 not_pending', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    const res = await manage('reject');
    expect((await res.json()).data.member).toBeNull();
    expect(world.members[OTHER_USER_ID]).toBeUndefined();
    expect(notifications()).toHaveLength(0);

    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    const again = await manage('reject');
    expect(again.status).toBe(409);
    expect((await again.json()).details).toEqual({ reason: 'not_pending' });
  });

  it('only the owner promotes, demotes and transfers', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    for (const action of ['promote', 'demote', 'transfer_ownership']) {
      const res = await manage(action);
      expect(res.status).toBe(403);
      expect((await res.json()).details).toEqual({ reason: 'not_group_owner' });
    }
  });

  it('the owner promotes and demotes, notifying the new role', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    await manage('promote');
    expect(world.members[OTHER_USER_ID].role).toBe('admin');
    await manage('demote');
    expect(world.members[OTHER_USER_ID].role).toBe('member');
    const sent = notifications();
    expect(sent.map((p) => p[1])).toEqual(['group_role_changed', 'group_role_changed']);
    expect(JSON.parse(sent[0][6] as string)).toMatchObject({ role: 'admin', groupSlug: 'trail-vigo' });
    expect(JSON.parse(sent[1][6] as string)).toMatchObject({ role: 'member' });
  });

  it('promote: pending → 409 not_active; already admin → no-op', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    expect((await (await manage('promote')).json()).details).toEqual({ reason: 'not_active' });
    world.members[OTHER_USER_ID] = { role: 'admin', status: 'active' };
    expect((await (await manage('promote')).json()).data.changed).toBe(false);
  });

  it('transfer_ownership: owner → admin first, then target → owner, in one transaction', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    const res = await manage('transfer_ownership');
    expect(res.status).toBe(200);
    expect(world.members[USER_ID].role).toBe('admin');
    expect(world.members[OTHER_USER_ID].role).toBe('owner');
    const updates = client.query.mock.calls.map(([sql]) => String(sql)).filter((s) => s.startsWith('UPDATE group_members SET role'));
    expect(updates[0]).toContain("role = 'admin'");
    expect(updates[1]).toContain("role = 'owner'");
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
    expect(JSON.parse(notifications()[0][6] as string)).toMatchObject({ role: 'owner' });
  });

  it('404 member_not_found and 404 for an invisible group', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    const res = await manage('promote');
    expect((await res.json()).details).toEqual({ reason: 'member_not_found' });
    world.group = null;
    expect((await manage('promote')).status).toBe(404);
  });
});

describe('DELETE /api/private/groups/:id/members/:userId', () => {
  const remove = (target = OTHER_USER_ID) => REMOVE(req('/x', 'DELETE'), groupParams({ userId: target }));

  it('an admin removes a member', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    const res = await remove();
    expect((await res.json()).data).toEqual({ groupId: GROUP_ID, userId: OTHER_USER_ID, removed: true });
    expect(world.members[OTHER_USER_ID]).toBeUndefined();
    expect(callsWith('UPDATE groups SET member_count')).toHaveLength(1);
  });

  it('an admin cannot remove another admin or the owner', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'admin', status: 'active' };
    world.members[THIRD_USER_ID] = { role: 'owner', status: 'active' };
    expect((await remove()).status).toBe(403);
    expect((await remove(THIRD_USER_ID)).status).toBe(403);
    expect(world.members[OTHER_USER_ID]).toBeDefined();
  });

  it('the owner removes an admin; a member removes nobody', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'admin', status: 'active' };
    expect((await (await remove()).json()).data.removed).toBe(true);
    world.members[USER_ID] = { role: 'member', status: 'active' };
    world.members[THIRD_USER_ID] = { role: 'member', status: 'active' };
    expect((await remove(THIRD_USER_ID)).status).toBe(403);
  });

  it('is idempotent and refuses self', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    expect((await (await remove()).json()).data.removed).toBe(false);
    expect((await remove(USER_ID)).status).toBe(400);
  });
});

describe('group chat membership sync (same transaction)', () => {
  const syncs = () =>
    client.query.mock.calls
      .filter(([sql]) => String(sql).includes('/* chat:sync-group */'))
      .map(([, params]) => params as unknown[]);

  it('joining an open group adds me to its chat; a pending request does not', async () => {
    expect((await JOIN(req('/x', 'POST'), groupParams())).status).toBe(201);
    expect(syncs()).toEqual([[GROUP_ID, [USER_ID]]]);
    expect(callsWith('/* chat:sync-group-meetups */')[0][1]).toEqual([GROUP_ID, [USER_ID]]);
    expect(mockedQuery.mock.calls.some(([sql]) => String(sql).includes('/* chat:'))).toBe(false);

    vi.clearAllMocks();
    delete world.members[USER_ID];
    world.group!.join_policy = 'approval';
    await JOIN(req('/x', 'POST'), groupParams());
    expect(syncs()).toEqual([]);
  });

  it('leave, approve, remove, promote, demote and transfer resync the people involved', async () => {
    world.members[USER_ID] = { role: 'member', status: 'active' };
    await LEAVE(req('/x', 'DELETE'), groupParams());
    expect(syncs()).toEqual([[GROUP_ID, [USER_ID]]]);

    const manage = (action: string) => MANAGE(req('/x', 'PATCH', { action }), groupParams({ userId: OTHER_USER_ID }));
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    vi.clearAllMocks();
    await manage('approve');
    await manage('promote');
    await manage('demote');
    await manage('transfer_ownership');
    expect(syncs()).toEqual([
      [GROUP_ID, [OTHER_USER_ID]],
      [GROUP_ID, [OTHER_USER_ID]],
      [GROUP_ID, [OTHER_USER_ID]],
      [GROUP_ID, [USER_ID, OTHER_USER_ID]],
    ]);

    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    world.members[THIRD_USER_ID] = { role: 'member', status: 'active' };
    vi.clearAllMocks();
    await REMOVE(req('/x', 'DELETE'), groupParams({ userId: THIRD_USER_ID }));
    expect(syncs()).toEqual([[GROUP_ID, [THIRD_USER_ID]]]);
  });

  it('rejecting a pending request touches no chat', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    await MANAGE(req('/x', 'PATCH', { action: 'reject' }), groupParams({ userId: OTHER_USER_ID }));
    expect(syncs()).toEqual([]);
  });
});
