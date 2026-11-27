import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET as SUGGESTIONS } from '@/app/api/webadmin/group-suggestions/route';
import { GET as SUGGESTION, PATCH as REVIEW } from '@/app/api/webadmin/group-suggestions/[id]/route';
import { GET as GROUPS, POST as CREATE } from '@/app/api/webadmin/groups/route';
import { DELETE as DEACTIVATE, GET as GROUP, PATCH as EDIT } from '@/app/api/webadmin/groups/[id]/route';
import { GET as MEMBERS, PATCH as SET_ROLE } from '@/app/api/webadmin/groups/[id]/members/route';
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
} from '../../helpers';
import { created, GROUP_ID, groupRow, newWorld, SUGGESTION_ID, worldHandler, type World } from '../../group-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

/** USER_ID is the platform admin; OTHER_USER_ID suggested the group. */
let world: World;
let suggestion: { status: string; user_id: string } | null;
let takenSlugs: string[];
let groupState: { type: string; municipality_id: string | null } | null;

const adminGroupRow = () => ({
  ...groupRow(),
  is_active: true,
  meta_description: null,
  created_by: USER_ID,
  updated_at: created,
  owner_id: OTHER_USER_ID,
  owner_name: 'Ana',
  owner_email: 'ana@example.com',
  total: '7',
});

const suggestionRow = () => ({
  id: SUGGESTION_ID,
  user_id: OTHER_USER_ID,
  name: 'Trail Vigo',
  description: 'Sábados',
  sports: ['trail'],
  type: 'local',
  status: suggestion?.status ?? 'pending',
  admin_note: null,
  reviewed_by: null,
  reviewed_at: null,
  created_at: created,
  cursor_k: '',
  municipality_id: '36057',
  municipality_name: 'Vigo',
  province_name: 'Pontevedra',
  created_group_id: null,
  created_group_slug: null,
  user_name: 'Ana',
  user_email: 'ana@example.com',
  total: '1',
});

const handler = (sql: string, params: unknown[]) => {
  if (sql.includes('FROM municipalities WHERE id = $1')) return { rows: params[0] === '36057' ? [municipalityRow()] : [] };
  if (sql.startsWith('SELECT status, user_id FROM group_suggestions')) return { rows: suggestion ? [suggestion] : [] };
  if (sql.includes('FROM group_suggestions s')) return { rows: suggestion ? [suggestionRow()] : [] };
  if (sql.startsWith('UPDATE group_suggestions')) {
    if (!suggestion || suggestion.status !== 'pending') return { rows: [] };
    suggestion.status = sql.includes("'approved'") ? 'approved' : 'rejected';
    return { rows: [{ user_id: suggestion.user_id }], rowCount: 1 };
  }
  if (sql.startsWith('SELECT slug FROM groups')) return { rows: takenSlugs.map((slug) => ({ slug })) };
  if (sql.startsWith('INSERT INTO groups')) return { rows: [{ id: GROUP_ID }] };
  if (sql.includes('o.user_id AS owner_id')) return { rows: groupState ? [adminGroupRow()] : [] };
  if (sql.startsWith('SELECT type, municipality_id FROM groups')) return { rows: groupState ? [groupState] : [] };
  if (sql.startsWith('UPDATE groups SET is_active = false')) return { rowCount: groupState ? 1 : 0 };
  if (sql.startsWith('SELECT 1 FROM groups WHERE id')) return { rows: groupState ? [{}] : [] };
  if (sql.startsWith('SELECT user_id, role, status FROM group_members')) {
    return {
      rows: Object.entries(world.members)
        .filter(([id, m]) => id === params[1] || m.role === 'owner')
        .map(([user_id, m]) => ({ user_id, ...m })),
    };
  }
  if (sql.includes('COUNT(*) OVER ()') && sql.includes('FROM group_members gm')) {
    return {
      rows: [{ user_id: OTHER_USER_ID, name: 'Ana', email: 'ana@example.com', role: 'owner', status: 'active', is_active: true, joined_at: created, requested_at: null, total: '1' }],
    };
  }
  return worldHandler(world)(sql, params);
};

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const txCalls = (fragment: string) => client.query.mock.calls.filter(([sql]) => String(sql).includes(fragment));
const notifications = () => callsWith('INSERT INTO notifications').map(([, params]) => params);

const req = (url: string, method = 'GET', body?: unknown) => makeRequest(url, { method, body, headers: authHeaders });
const sParams = routeParams({ id: SUGGESTION_ID });
const gParams = routeParams({ id: GROUP_ID });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  world = newWorld({ admin: true, profiles: { [USER_ID]: true, [OTHER_USER_ID]: true, [THIRD_USER_ID]: true } });
  suggestion = { status: 'pending', user_id: OTHER_USER_ID };
  takenSlugs = [];
  groupState = { type: 'general', municipality_id: null };
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

describe('auth tiers', () => {
  const everyHandler = () => [
    SUGGESTIONS(req('/x'), noParams),
    SUGGESTION(req('/x'), sParams),
    REVIEW(req('/x', 'PATCH', { action: 'reject' }), sParams),
    GROUPS(req('/x'), noParams),
    CREATE(req('/x', 'POST', {}), noParams),
    GROUP(req('/x'), gParams),
    EDIT(req('/x', 'PATCH', {}), gParams),
    DEACTIVATE(req('/x', 'DELETE'), gParams),
    MEMBERS(req('/x'), gParams),
    SET_ROLE(req('/x', 'PATCH', {}), gParams),
  ];

  it('403 for signed-in people who are not platform admins', async () => {
    world.admin = false;
    for (const res of await Promise.all(everyHandler())) expect(res.status).toBe(403);
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('401 without a valid token', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: new Error('bad') });
    for (const res of await Promise.all(everyHandler())) expect(res.status).toBe(401);
  });
});

describe('group suggestions review', () => {
  it('GET lists with a status filter; 400 for an unknown status', async () => {
    const res = await SUGGESTIONS(req('/x?status=pending&limit=10'), noParams);
    const { data } = await res.json();
    expect(data).toMatchObject({ total: 1, limit: 10, offset: 0 });
    expect(data.items[0]).toMatchObject({ id: SUGGESTION_ID, user: { userId: OTHER_USER_ID, email: 'ana@example.com' } });
    expect(callsWith('COUNT(*) OVER ()')[0][1]).toEqual(['pending', 10, 0]);
    expect((await SUGGESTIONS(req('/x?status=done'), noParams)).status).toBe(400);
  });

  it('approve creates group + sports + owner and marks the suggestion, all in ONE transaction', async () => {
    const res = await REVIEW(
      req('/x', 'PATCH', { action: 'approve', group: { joinPolicy: 'approval', sports: [{ sport: 'trail', levels: ['beginner'] }] } }),
      sParams
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.group).toEqual({ id: GROUP_ID, slug: 'trail-vigo', name: 'Trail Vigo' });
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
    // Everything that writes ran on the transaction client.
    const insertGroup = txCalls('INSERT INTO groups')[0][1];
    expect(insertGroup.slice(0, 7)).toEqual(['Trail Vigo', 'trail-vigo', 'Sábados', 'local', '36057', 'public', 'approval']);
    expect(txCalls('INSERT INTO group_sports')[0][1]).toEqual([GROUP_ID, 'trail', ['beginner'], [], true]);
    expect(txCalls("'owner', 'active'")[0][1]).toEqual([GROUP_ID, OTHER_USER_ID, USER_ID]);
    expect(txCalls("status = 'approved'")[0][1]).toEqual([SUGGESTION_ID, GROUP_ID, USER_ID]);
    expect(txCalls('UPDATE groups SET member_count')).toHaveLength(1);
    expect(world.members[OTHER_USER_ID]).toEqual({ role: 'owner', status: 'active' });
    expect(mockedQuery.mock.calls.some(([sql]) => String(sql).startsWith('INSERT INTO group'))).toBe(false);
    const [n] = notifications();
    expect(n.slice(0, 6)).toEqual([OTHER_USER_ID, 'group_suggestion_approved', null, 'group', GROUP_ID, '/private/groups/trail-vigo']);
  });

  it('approve with another owner and a slug collision', async () => {
    takenSlugs = ['trail-vigo'];
    await REVIEW(req('/x', 'PATCH', { action: 'approve', ownerUserId: THIRD_USER_ID }), sParams);
    expect(txCalls('INSERT INTO groups')[0][1][1]).toBe('trail-vigo-2');
    expect(world.members[THIRD_USER_ID]?.role).toBe('owner');
    expect(txCalls('pg_advisory_xact_lock')).toHaveLength(1);
  });

  it('approve: 409 not_pending, 400 owner_unavailable, 400 invalid group fields', async () => {
    world.profiles[THIRD_USER_ID] = false;
    const unavailable = await REVIEW(req('/x', 'PATCH', { action: 'approve', ownerUserId: THIRD_USER_ID }), sParams);
    expect((await unavailable.json()).details).toEqual({ field: 'ownerUserId', reason: 'owner_unavailable' });
    expect(txCalls('INSERT INTO groups')).toHaveLength(0);

    const bad = await REVIEW(req('/x', 'PATCH', { action: 'approve', group: { visibility: 'secret' } }), sParams);
    expect((await bad.json()).details).toMatchObject({ field: 'visibility' });
    const badTown = await REVIEW(req('/x', 'PATCH', { action: 'approve', group: { municipalityId: '99999' } }), sParams);
    expect((await badTown.json()).details).toEqual({ field: 'municipalityId', code: 'invalid' });
    expect((await REVIEW(req('/x', 'PATCH', { action: 'approve', group: [] }), sParams)).status).toBe(400);
    expect((await REVIEW(req('/x', 'PATCH', { action: 'approve', ownerUserId: 'x' }), sParams)).status).toBe(400);

    suggestion!.status = 'approved';
    const twice = await REVIEW(req('/x', 'PATCH', { action: 'approve' }), sParams);
    expect(twice.status).toBe(409);
    expect((await twice.json()).details).toEqual({ reason: 'not_pending', status: 'approved' });
  });

  it('reject with a note notifies the suggester; 400 for a too long note; 404', async () => {
    const res = await REVIEW(req('/x', 'PATCH', { action: 'reject', note: 'Ya existe' }), sParams);
    expect(res.status).toBe(200);
    expect(callsWith("status = 'rejected'")[0][1]).toEqual([SUGGESTION_ID, 'Ya existe', USER_ID]);
    const [n] = notifications();
    expect(n.slice(0, 2)).toEqual([OTHER_USER_ID, 'group_suggestion_rejected']);
    expect(JSON.parse(n[6] as string)).toMatchObject({ note: 'Ya existe' });

    expect((await REVIEW(req('/x', 'PATCH', { action: 'reject', note: 'x'.repeat(1001) }), sParams)).status).toBe(400);
    suggestion = null;
    expect((await REVIEW(req('/x', 'PATCH', { action: 'reject' }), sParams)).status).toBe(404);
    expect((await REVIEW(req('/x', 'PATCH', { action: 'maybe' }), sParams)).status).toBe(400);
  });
});

describe('admin groups', () => {
  it('GET lists with search as a literal pattern', async () => {
    const res = await GROUPS(req('/x?search=50%&status=inactive'), noParams);
    const { data } = await res.json();
    expect(data.total).toBe(7);
    expect(data.items[0]).toMatchObject({ id: GROUP_ID, isActive: true, owner: { userId: OTHER_USER_ID } });
    expect(callsWith('COUNT(*) OVER ()')[0][1]).toEqual(['%50\\%%', false, 25, 0]);
    expect((await GROUPS(req('/x?status=gone'), noParams)).status).toBe(400);
  });

  it('POST creates the group with its owner in one transaction (201)', async () => {
    const res = await CREATE(
      req('/x', 'POST', { name: 'Montaña Lugo', sports: ['trekking'], type: 'general', ownerUserId: THIRD_USER_ID }),
      noParams
    );
    expect(res.status).toBe(201);
    expect(txCalls('INSERT INTO groups')[0][1][1]).toBe('montana-lugo');
    expect(world.members[THIRD_USER_ID]).toEqual({ role: 'owner', status: 'active' });
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
  });

  it('POST: 400 without owner, invalid fields, unknown town, unavailable owner', async () => {
    const body = { name: 'Montaña Lugo', sports: ['trekking'], ownerUserId: THIRD_USER_ID };
    expect((await (await CREATE(req('/x', 'POST', { ...body, ownerUserId: undefined }), noParams)).json()).details).toEqual({ field: 'ownerUserId' });
    expect((await (await CREATE(req('/x', 'POST', { ...body, name: 'x' }), noParams)).json()).details).toMatchObject({ field: 'name' });
    expect((await (await CREATE(req('/x', 'POST', { ...body, sports: ['golf'] }), noParams)).json()).details).toMatchObject({ field: 'sports' });
    expect((await (await CREATE(req('/x', 'POST', { ...body, type: 'local' }), noParams)).json()).details).toMatchObject({ field: 'municipalityId', code: 'required' });
    expect((await (await CREATE(req('/x', 'POST', { ...body, municipalityId: '99999' }), noParams)).json()).details).toMatchObject({ field: 'municipalityId' });
    world.profiles[THIRD_USER_ID] = false;
    expect((await (await CREATE(req('/x', 'POST', body), noParams)).json()).details).toMatchObject({ reason: 'owner_unavailable' });
    expect(txCalls('INSERT INTO groups')).toHaveLength(0);
  });

  it('PATCH updates whitelisted columns with parameters and replaces sports', async () => {
    const res = await EDIT(
      req('/x', 'PATCH', { name: 'Trail Vigo Pro', sexes: ['female'], sports: ['running'], isActive: true, slug: 'hack' }),
      gParams
    );
    expect(res.status).toBe(200);
    const [sql, params] = txCalls('UPDATE groups SET')[0];
    expect(sql).toBe('UPDATE groups SET name = $2, sexes = $3::text[], is_active = $4 WHERE id = $1');
    expect(params).toEqual([GROUP_ID, 'Trail Vigo Pro', ['female'], true]);
    expect(txCalls('DELETE FROM group_sports')).toHaveLength(1);
    expect(txCalls('INSERT INTO group_sports')[0][1]).toEqual([GROUP_ID, 'running', [], [], true]);
  });

  it('PATCH: a local group needs a town; 404; 400 invalid isActive', async () => {
    const res = await EDIT(req('/x', 'PATCH', { type: 'local' }), gParams);
    expect((await res.json()).details).toEqual({ field: 'municipalityId', code: 'required' });
    expect((await EDIT(req('/x', 'PATCH', { isActive: 'yes' }), gParams)).status).toBe(400);
    groupState = null;
    expect((await EDIT(req('/x', 'PATCH', { name: 'Nuevo nombre' }), gParams)).status).toBe(404);
  });

  it('DELETE is a soft delete', async () => {
    const res = await DEACTIVATE(req('/x', 'DELETE'), gParams);
    expect((await res.json()).data).toEqual({ id: GROUP_ID, isActive: false });
    expect(callsWith('UPDATE groups SET is_active = false')).toHaveLength(1);
    expect(callsWith('DELETE FROM groups')).toHaveLength(0);
    groupState = null;
    expect((await DEACTIVATE(req('/x', 'DELETE'), gParams)).status).toBe(404);
  });

  it('GET one: 200 and 404; 400 bad id', async () => {
    expect((await (await GROUP(req('/x'), gParams)).json()).data.owner.email).toBe('ana@example.com');
    groupState = null;
    expect((await GROUP(req('/x'), gParams)).status).toBe(404);
    expect((await GROUP(req('/x'), routeParams({ id: 'x' }))).status).toBe(400);
  });
});

describe('admin group members', () => {
  it('GET lists every member (no block filter)', async () => {
    const res = await MEMBERS(req('/x?status=active'), gParams);
    const { data } = await res.json();
    expect(data.items[0]).toMatchObject({ userId: OTHER_USER_ID, role: 'owner', email: 'ana@example.com' });
    const [sql, params] = callsWith('COUNT(*) OVER ()')[0];
    expect(sql).not.toContain('blocked_users');
    expect(params).toEqual([GROUP_ID, 'active', null, 25, 0]);
    expect((await MEMBERS(req('/x?status=banned'), gParams)).status).toBe(400);
  });

  it('PATCH role owner transfers ownership in one transaction and notifies', async () => {
    world.members[OTHER_USER_ID] = { role: 'owner', status: 'active' };
    world.members[THIRD_USER_ID] = { role: 'member', status: 'active' };
    const res = await SET_ROLE(req('/x', 'PATCH', { userId: THIRD_USER_ID, role: 'owner' }), gParams);
    expect((await res.json()).data).toEqual({ groupId: GROUP_ID, userId: THIRD_USER_ID, role: 'owner', changed: true });
    expect(world.members[OTHER_USER_ID].role).toBe('admin');
    expect(world.members[THIRD_USER_ID].role).toBe('owner');
    expect(notifications()[0].slice(0, 2)).toEqual([THIRD_USER_ID, 'group_role_changed']);
  });

  it('PATCH adds a non-member directly; the owner cannot be demoted; 400 bad role', async () => {
    const res = await SET_ROLE(req('/x', 'PATCH', { userId: THIRD_USER_ID, role: 'admin' }), gParams);
    expect(res.status).toBe(200);
    expect(world.members[THIRD_USER_ID]).toEqual({ role: 'admin', status: 'active' });

    world.members[OTHER_USER_ID] = { role: 'owner', status: 'active' };
    const demote = await SET_ROLE(req('/x', 'PATCH', { userId: OTHER_USER_ID, role: 'member' }), gParams);
    expect(demote.status).toBe(409);
    expect((await demote.json()).details).toEqual({ reason: 'owner_required' });

    expect((await SET_ROLE(req('/x', 'PATCH', { userId: THIRD_USER_ID, role: 'boss' }), gParams)).status).toBe(400);
    expect((await SET_ROLE(req('/x', 'PATCH', { role: 'admin' }), gParams)).status).toBe(400);
  });
});
