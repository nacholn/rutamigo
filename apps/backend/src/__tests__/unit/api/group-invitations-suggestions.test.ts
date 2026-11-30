import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PENDING_GROUP_SUGGESTIONS } from '@rutamigo/config';
import { query, withTransaction } from '@/lib/db';
import { GET as GROUP_INVITATIONS, POST as INVITE } from '@/app/api/private/groups/[id]/invitations/route';
import { GET as MY_INVITATIONS } from '@/app/api/private/group-invitations/route';
import { DELETE as CANCEL, PATCH as RESPOND } from '@/app/api/private/group-invitations/[id]/route';
import { GET as MY_SUGGESTIONS, POST as SUGGEST } from '@/app/api/private/group-suggestions/route';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  municipalityRow,
  noParams,
  OTHER_USER_ID,
  routeParams,
  summaryRow,
  THIRD_USER_ID,
  USER_ID,
  notificationInserts,
} from '../../helpers';
import {
  created,
  GROUP_ID,
  INVITATION_ID,
  NEW_ID,
  newWorld,
  SUGGESTION_ID,
  worldHandler,
  type Invitation,
  type World,
} from '../../group-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

let world: World;
let extra: (sql: string, params: unknown[]) => { rows?: unknown[]; rowCount?: number } | undefined;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const notifications = () => notificationInserts(allCalls());

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });

const prefixed = (prefix: string, row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [`${prefix}${k}`, v]));

const invitationRow = (overrides: Record<string, unknown> = {}) => ({
  id: NEW_ID,
  status: 'pending',
  created_at: created,
  responded_at: null,
  cursor_k: '2026-11-20T10:00:00.000000Z',
  group_id: GROUP_ID,
  group_slug: 'trail-vigo',
  group_name: 'Trail Vigo',
  group_type: 'local',
  group_image: null,
  group_member_count: 3,
  ...prefixed('inv_', summaryRow(USER_ID, 'Yo')),
  ...prefixed('ine_', summaryRow(OTHER_USER_ID, 'Ana')),
  ...overrides,
});

const pendingInvitation = (overrides: Partial<Invitation> = {}): Invitation => ({
  id: INVITATION_ID,
  group_id: GROUP_ID,
  inviter_id: OTHER_USER_ID,
  invitee_id: USER_ID,
  status: 'pending',
  responded_at: null,
  group_active: true,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  world = newWorld({ profiles: { [USER_ID]: true, [OTHER_USER_ID]: true, [THIRD_USER_ID]: true } });
  world.rows.invitations = [invitationRow()];
  extra = () => undefined;
  const handler = (sql: string, params: unknown[]) => extra(sql, params) ?? worldHandler(world)(sql, params);
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

describe('auth', () => {
  it('answers 401 without a token on every handler', async () => {
    const p = routeParams({ id: GROUP_ID });
    const anon = (method = 'GET', body?: unknown) => req('/x', method, body, false);
    expect((await GROUP_INVITATIONS(anon(), p)).status).toBe(401);
    expect((await INVITE(anon('POST', { userId: OTHER_USER_ID }), p)).status).toBe(401);
    expect((await MY_INVITATIONS(anon(), noParams)).status).toBe(401);
    expect((await RESPOND(anon('PATCH', { action: 'accept' }), p)).status).toBe(401);
    expect((await CANCEL(anon('DELETE'), p)).status).toBe(401);
    expect((await MY_SUGGESTIONS(anon(), noParams)).status).toBe(401);
    expect((await SUGGEST(anon('POST', {}), noParams)).status).toBe(401);
  });
});

// ── Invitations ────────────────────────────────────────────────────────────────

describe('POST /api/private/groups/:id/invitations', () => {
  const invite = (userId: unknown = OTHER_USER_ID) =>
    INVITE(req('/x', 'POST', { userId }), routeParams({ id: GROUP_ID }));

  it('owner / admins invite: 201 with the invitation and the invitee is notified', async () => {
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    const res = await invite();
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data).toMatchObject({ id: NEW_ID, status: 'pending', group: { slug: 'trail-vigo' } });
    expect(data.invitee.userId).toBe(OTHER_USER_ID);
    expect(world.invitations[NEW_ID]).toMatchObject({ inviter_id: USER_ID, invitee_id: OTHER_USER_ID });
    const [n] = notifications();
    expect(n.slice(0, 5)).toEqual([OTHER_USER_ID, 'group_invitation', USER_ID, 'group_invitation', NEW_ID]);
  });

  it('is idempotent: the pending invitation comes back with 200, nobody notified again', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.invitations[INVITATION_ID] = pendingInvitation({ inviter_id: USER_ID, invitee_id: OTHER_USER_ID });
    const res = await invite();
    expect(res.status).toBe(200);
    expect(callsWith('INSERT INTO group_invitations')).toHaveLength(0);
    expect(notifications()).toHaveLength(0);
  });

  it('403 for plain members', async () => {
    world.members[USER_ID] = { role: 'member', status: 'active' };
    const res = await invite();
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'not_group_manager' });
  });

  it('blocked either way → 404 user_not_available (never reveals the block)', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.blocks.add(`${OTHER_USER_ID}|${USER_ID}`);
    const res = await invite();
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'user_not_available' });
    world.blocks.clear();
    world.profiles[OTHER_USER_ID] = false;
    expect((await invite()).status).toBe(404);
  });

  it('409 already_member / join_request_pending; 400 self and bad id', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    expect((await (await invite()).json()).details).toEqual({ reason: 'already_member' });
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    expect((await (await invite()).json()).details).toEqual({ reason: 'join_request_pending' });
    expect((await invite(USER_ID)).status).toBe(400);
    expect((await invite('nope')).status).toBe(400);
  });

  it('404 for a private group I am not part of', async () => {
    world.group!.visibility = 'private';
    expect((await invite()).status).toBe(404);
  });
});

describe('invitation lists', () => {
  it('group list: owner / admins only, invitees blocked with me filtered in SQL', async () => {
    world.members[USER_ID] = { role: 'member', status: 'active' };
    expect((await GROUP_INVITATIONS(req('/x'), routeParams({ id: GROUP_ID }))).status).toBe(403);
    world.members[USER_ID] = { role: 'owner', status: 'active' };
    const res = await GROUP_INVITATIONS(req('/x'), routeParams({ id: GROUP_ID }));
    expect(res.status).toBe(200);
    const [sql, params] = callsWith('gi.group_id = $2')[0];
    expect(sql).toContain('bu.blocked_id = gi.invitee_id');
    expect(params.slice(0, 2)).toEqual([USER_ID, GROUP_ID]);
  });

  it('my list: received, pending, inviters blocked either way filtered in SQL', async () => {
    const res = await MY_INVITATIONS(req('/api/private/group-invitations'), noParams);
    const { data } = await res.json();
    expect(data.items[0]).toMatchObject({ id: NEW_ID, inviter: { userId: USER_ID, name: 'Yo' } });
    const [sql, params] = callsWith('gi.invitee_id = $1')[0];
    expect(sql).toContain('bu.blocked_id = gi.inviter_id');
    expect(sql).toContain('g.is_active');
    expect(params[0]).toBe(USER_ID);
  });
});

describe('PATCH /api/private/group-invitations/:id', () => {
  const respond = (action: unknown) => RESPOND(req('/x', 'PATCH', { action }), routeParams({ id: INVITATION_ID }));

  it('accept → active member (even in approval groups) in one transaction', async () => {
    world.group!.join_policy = 'approval';
    world.invitations[INVITATION_ID] = pendingInvitation();
    const res = await respond('accept');
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      id: INVITATION_ID,
      status: 'accepted',
      respondedAt: created.toISOString(),
    });
    expect(world.members[USER_ID]).toEqual({ role: 'member', status: 'active' });
    expect(callsWith('UPDATE groups SET member_count')).toHaveLength(1);
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
  });

  it('accept turns my pending join request into an active membership', async () => {
    world.members[USER_ID] = { role: 'member', status: 'pending' };
    world.invitations[INVITATION_ID] = pendingInvitation();
    await respond('accept');
    expect(world.members[USER_ID].status).toBe('active');
  });

  it('decline does not create a membership; repeating it is 200, the other answer 409', async () => {
    world.invitations[INVITATION_ID] = pendingInvitation();
    expect((await (await respond('decline')).json()).data.status).toBe('declined');
    expect(world.members[USER_ID]).toBeUndefined();
    expect((await respond('decline')).status).toBe(200);
    const conflict = await respond('accept');
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).details).toEqual({ reason: 'not_pending', status: 'declined' });
  });

  it("404 for someone else's invitation or an inactive group; 400 bad action / id", async () => {
    world.invitations[INVITATION_ID] = pendingInvitation({ invitee_id: THIRD_USER_ID });
    expect((await respond('accept')).status).toBe(404);
    world.invitations[INVITATION_ID] = pendingInvitation({ group_active: false });
    expect((await respond('accept')).status).toBe(404);
    expect((await respond('maybe')).status).toBe(400);
    expect((await RESPOND(req('/x', 'PATCH', { action: 'accept' }), routeParams({ id: 'x' }))).status).toBe(400);
  });
});

describe('DELETE /api/private/group-invitations/:id', () => {
  const cancel = () => CANCEL(req('/x', 'DELETE'), routeParams({ id: INVITATION_ID }));

  it('the inviter cancels: status cancelled and the notification deleted; idempotent', async () => {
    world.invitations[INVITATION_ID] = pendingInvitation({ inviter_id: USER_ID, invitee_id: OTHER_USER_ID });
    expect((await (await cancel()).json()).data).toEqual({ id: INVITATION_ID, cancelled: true });
    expect(world.invitations[INVITATION_ID].status).toBe('cancelled');
    expect(callsWith("type = 'group_invitation'")[0][1]).toEqual([INVITATION_ID]);
    expect((await (await cancel()).json()).data.cancelled).toBe(false);
  });

  it('another admin can cancel; a plain member gets 403; the invitee 404', async () => {
    world.invitations[INVITATION_ID] = pendingInvitation({ inviter_id: OTHER_USER_ID, invitee_id: THIRD_USER_ID });
    world.members[USER_ID] = { role: 'member', status: 'active' };
    expect((await cancel()).status).toBe(403);
    world.members[USER_ID] = { role: 'admin', status: 'active' };
    expect((await cancel()).status).toBe(200);

    world.invitations[INVITATION_ID] = pendingInvitation();
    delete world.members[USER_ID];
    expect((await cancel()).status).toBe(404);
  });

  it('409 when already answered', async () => {
    world.invitations[INVITATION_ID] = pendingInvitation({ inviter_id: USER_ID, invitee_id: OTHER_USER_ID, status: 'accepted' });
    expect((await cancel()).status).toBe(409);
  });
});

// ── Suggestions ────────────────────────────────────────────────────────────────

describe('group suggestions', () => {
  let pending: number;
  const suggestionRow = {
    id: SUGGESTION_ID,
    user_id: USER_ID,
    name: 'Trail Vigo',
    description: null,
    sports: ['trail'],
    type: 'local',
    status: 'pending',
    admin_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: created,
    cursor_k: '2026-11-20T10:00:00.000000Z',
    municipality_id: '36057',
    municipality_name: 'Vigo',
    province_name: 'Pontevedra',
    created_group_id: null,
    created_group_slug: null,
    user_name: 'Yo',
    user_email: 'yo@example.com',
  };

  beforeEach(() => {
    pending = 0;
    extra = (sql) => {
      if (sql.includes('FROM municipalities WHERE id = $1')) return { rows: [municipalityRow()] };
      if (sql.startsWith('SELECT COUNT(*) AS count FROM group_suggestions')) return { rows: [{ count: String(pending) }] };
      if (sql.startsWith('INSERT INTO group_suggestions')) return { rows: [{ id: SUGGESTION_ID }] };
      if (sql.includes('FROM group_suggestions s')) return { rows: [suggestionRow] };
      return undefined;
    };
  });

  const suggest = (body: Record<string, unknown>) =>
    SUGGEST(req('/api/private/group-suggestions', 'POST', body), noParams);
  const valid = { name: 'Trail Vigo', sports: ['trail'], type: 'local', municipalityId: '36057' };

  it('201 with the suggestion; values go to SQL as parameters', async () => {
    const res = await suggest({ ...valid, description: "x'); DROP TABLE groups;--" });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toMatchObject({
      id: SUGGESTION_ID,
      status: 'pending',
      municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
      createdGroup: null,
    });
    const [sql, params] = callsWith('INSERT INTO group_suggestions')[0];
    expect(sql).not.toContain('DROP');
    expect(params).toEqual([USER_ID, 'Trail Vigo', "x'); DROP TABLE groups;--", ['trail'], 'local', '36057']);
    expect(callsWith('pg_advisory_xact_lock')[0][1]).toEqual([`group-suggestions:${USER_ID}`]);
  });

  it(`429 too_many_pending_suggestions at ${MAX_PENDING_GROUP_SUGGESTIONS} pending`, async () => {
    pending = MAX_PENDING_GROUP_SUGGESTIONS;
    const res = await suggest(valid);
    expect(res.status).toBe(429);
    expect((await res.json()).details).toEqual({ reason: 'too_many_pending_suggestions', max: 3 });
    expect(callsWith('INSERT INTO group_suggestions')).toHaveLength(0);
  });

  it.each([
    [{ name: 'ab' }, 'name', 'too_short'],
    [{ name: 'x'.repeat(121) }, 'name', 'too_long'],
    [{ sports: [] }, 'sports', 'required'],
    [{ sports: ['padel'] }, 'sports', 'invalid'],
    [{ type: 'company' }, 'type', 'invalid'],
    [{ municipalityId: null }, 'municipalityId', 'required'],
    [{ municipalityId: '3605' }, 'municipalityId', 'invalid'],
  ])('400 for %j', async (patch, field, code) => {
    const res = await suggest({ ...valid, ...patch });
    expect(res.status).toBe(400);
    expect((await res.json()).details).toMatchObject({ field, code });
  });

  it('400 when the municipality does not exist; 400 bad JSON; 403 without profile', async () => {
    extra = (sql) => (sql.includes('FROM municipalities WHERE id = $1') ? { rows: [] } : undefined);
    expect((await (await suggest(valid)).json()).details).toEqual({ field: 'municipalityId', code: 'invalid' });
    expect((await SUGGEST(req('/x', 'POST', 'not json'), noParams)).status).toBe(400);
    delete world.profiles[USER_ID];
    extra = (sql) => (sql.includes('FROM municipalities WHERE id = $1') ? { rows: [municipalityRow()] } : undefined);
    expect((await suggest(valid)).status).toBe(403);
  });

  it('GET lists mine newest first', async () => {
    const res = await MY_SUGGESTIONS(req('/api/private/group-suggestions'), noParams);
    expect((await res.json()).data.items[0].id).toBe(SUGGESTION_ID);
    const [sql, params] = callsWith('ORDER BY s.created_at DESC')[0];
    expect(sql).toContain('s.user_id = $1');
    expect(params[0]).toBe(USER_ID);
    expect((await MY_SUGGESTIONS(req('/x?cursor=zzz'), noParams)).status).toBe(400);
  });
});

describe('group chat membership sync on invitations', () => {
  it('accepting an invitation adds me to the group chat in the same transaction', async () => {
    world.invitations[INVITATION_ID] = pendingInvitation();
    await RESPOND(req('/x', 'PATCH', { action: 'accept' }), routeParams({ id: INVITATION_ID }));
    const syncs = client.query.mock.calls.filter(([sql]) => String(sql).includes('/* chat:sync-group */'));
    expect(syncs.map(([, params]) => params)).toEqual([[GROUP_ID, [USER_ID]]]);
  });

  it('declining touches no chat', async () => {
    world.invitations[INVITATION_ID] = pendingInvitation();
    await RESPOND(req('/x', 'PATCH', { action: 'decline' }), routeParams({ id: INVITATION_ID }));
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('/* chat:'))).toBe(false);
  });
});
