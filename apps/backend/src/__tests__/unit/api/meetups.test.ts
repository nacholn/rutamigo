import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET as LIST, POST as CREATE } from '@/app/api/private/meetups/route';
import { GET as DETAIL, PATCH } from '@/app/api/private/meetups/[id]/route';
import { DELETE as LEAVE, PUT as JOIN } from '@/app/api/private/meetups/[id]/rsvp/route';
import { GET as PARTICIPANTS } from '@/app/api/private/meetups/[id]/participants/route';
import { POST as ADD_GUEST } from '@/app/api/private/meetups/[id]/guests/route';
import { DELETE as REMOVE_GUEST } from '@/app/api/private/meetups/[id]/guests/[guestId]/route';
import { POST as CANCEL } from '@/app/api/private/meetups/[id]/cancel/route';
import { POST as REACTIVATE } from '@/app/api/private/meetups/[id]/reactivate/route';
import { POST as START } from '@/app/api/private/meetups/[id]/start/route';
import { POST as FINISH } from '@/app/api/private/meetups/[id]/finish/route';
import { PATCH as ATTENDANCE } from '@/app/api/private/meetups/[id]/attendance/route';
import { GET as COMMENTS, POST as COMMENT } from '@/app/api/private/meetups/[id]/comments/route';
import { DELETE as DELETE_COMMENT } from '@/app/api/private/meetups/[id]/comments/[commentId]/route';
import { GET as PUBLIC_LIST } from '@/app/api/public/meetups/route';
import { GET as PUBLIC_DETAIL } from '@/app/api/public/meetups/[idOrSlug]/route';
import { encodeCursor } from '@/lib/pagination';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  noParams,
  OTHER_USER_ID,
  routeParams,
  THIRD_USER_ID,
  USER_ID,
  notificationInserts,
} from '../../helpers';
import {
  addParticipant,
  baseGroup,
  COMMENT_ID,
  detailRow,
  FUTURE,
  GUEST_ID,
  M_GROUP_ID,
  MEETUP_ID,
  newMeetupWorld,
  NOW,
  OTHER_MEETUP_ID,
  ROUTE_ID,
  signedUp,
  waitlisted,
  meetupHandler,
  type MWorld,
} from '../../meetup-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };
const FOURTH_USER_ID = '55555555-5555-4555-8555-555555555555';

let world: MWorld;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const notifications = () =>
  notificationInserts(allCalls()).map((p) => ({
    userId: p[0],
    type: p[1],
    actorId: p[2],
    actionUrl: p[5],
    data: JSON.parse(p[6] as string),
  }));

const as = (userId: string) => getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });
const mp = (extra: Record<string, string> = {}) => routeParams({ id: MEETUP_ID, ...extra });
// `any` on purpose: test bodies are asserted loosely with toMatchObject.
const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; message?: string; error?: string; details?: any };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  as(USER_ID);
  world = newMeetupWorld();
  const handler = meetupHandler(world);
  const dispatch = (sql: string, params: unknown[]) => meetupHandler(world)(sql, params) ?? handler(sql, params);
  mockedQuery.mockImplementation(fakeDb(dispatch));
  client.query.mockImplementation(fakeDb(dispatch));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

afterEach(() => {
  vi.useRealTimers();
});

const inGroup = (overrides: Parameters<typeof baseGroup>[0] = {}) => {
  world.group = baseGroup(overrides);
  (world.meetup as NonNullable<MWorld['meetup']>).group_id = M_GROUP_ID;
};

// ── Auth tiers ─────────────────────────────────────────────────────────────────

describe('auth', () => {
  it('answers 401 without a token on every private handler and never touches the data', async () => {
    const anon = (method = 'GET', body?: unknown) => req('/x', method, body, false);
    const p = mp({ guestId: GUEST_ID, commentId: COMMENT_ID });
    const responses = await Promise.all([
      LIST(anon(), noParams),
      CREATE(anon('POST', {}), noParams),
      DETAIL(anon(), p),
      PATCH(anon('PATCH', {}), p),
      JOIN(anon('PUT'), p),
      LEAVE(anon('DELETE'), p),
      PARTICIPANTS(anon(), p),
      ADD_GUEST(anon('POST', { name: 'Luis' }), p),
      REMOVE_GUEST(anon('DELETE'), p),
      CANCEL(anon('POST', { reason: 'Lluvia' }), p),
      REACTIVATE(anon('POST'), p),
      START(anon('POST'), p),
      FINISH(anon('POST'), p),
      ATTENDANCE(anon('PATCH', { userId: USER_ID, status: 'present' }), p),
      COMMENTS(anon(), p),
      COMMENT(anon('POST', { content: 'Hola' }), p),
      DELETE_COMMENT(anon('DELETE'), p),
    ]);
    expect(responses.map((r) => r.status)).toEqual(responses.map(() => 401));
    expect(mockedTransaction).not.toHaveBeenCalled();
    expect(callsWith('/* meetup:')).toHaveLength(0);
  });

  it('public endpoints need no token', async () => {
    const res = await PUBLIC_LIST(makeRequest('/api/public/meetups'));
    expect(res.status).toBe(200);
  });
});

// ── Create ─────────────────────────────────────────────────────────────────────

describe('POST /api/private/meetups', () => {
  const body = {
    sport: 'trail',
    discipline: 'short',
    title: 'Trail del sábado',
    startsAt: '2026-12-05T08:30:00Z',
    timezone: 'Europe/Madrid',
    municipalityId: '36057',
    distanceKm: 15.5,
    elevationGainM: 600,
  };
  const create = (b: Record<string, unknown>) => CREATE(req('/api/private/meetups', 'POST', b), noParams);

  beforeEach(() => {
    world.meetup = null;
    world.participants = [];
  });

  it('creates the meetup and signs the organiser up in one transaction', async () => {
    const res = await create({ ...body, routeId: ROUTE_ID });
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
    const inTx = client.query.mock.calls.map(([sql]) => String(sql));
    expect(inTx.some((s) => s.includes('meetup:insert'))).toBe(true);
    expect(inTx.some((s) => s.includes('meetup:organizer-rsvp'))).toBe(true);
    expect(signedUp(world).map((x) => x.user_id)).toEqual([USER_ID]);
    expect(data).toMatchObject({ sport: 'trail', isOrganizer: true, myStatus: 'signed_up', visibility: 'public' });
    expect(data.slug).toMatch(/^trail-del-sabado-[0-9a-f]{8}$/);
    const [, params] = callsWith('meetup:insert')[0];
    expect(params[22]).toBe(49); // personal meetup: default cap
  });

  it('passes values as parameters, never in the SQL', async () => {
    await create({ ...body, title: "Trail'); DROP TABLE meetups;--" });
    const [sql, params] = callsWith('meetup:insert')[0];
    expect(sql).not.toContain('DROP');
    expect(params[6]).toBe("Trail'); DROP TABLE meetups;--");
  });

  it('400 per invalid field before any write', async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ ...body, discipline: 'road' }, 'discipline', 'mismatch'],
      [{ ...body, startsAt: '2026-11-01T08:00:00Z' }, 'startsAt', 'past'],
      [{ ...body, timezone: 'Nowhere/Land' }, 'timezone', 'invalid'],
      [{ ...body, paceMinSecPerKm: 90 }, 'paceMinSecPerKm', 'out_of_range'],
      [{ ...body, attributes: { dog_friendly: true } }, 'attributes', 'invalid'],
    ];
    for (const [b, field, code] of cases) {
      const res = await create(b);
      expect(res.status).toBe(400);
      expect((await json(res)).details).toEqual({ field, code });
    }
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('checks town and route exist', async () => {
    let res = await create({ ...body, municipalityId: '99999' });
    expect((await json(res)).details).toEqual({ field: 'municipalityId', code: 'not_found' });
    res = await create({ ...body, routeId: OTHER_MEETUP_ID });
    expect((await json(res)).details).toEqual({ field: 'routeId', code: 'not_found' });
    expect(callsWith('meetup:insert')).toHaveLength(0);
  });

  it('personal meetups are public only', async () => {
    const res = await create({ ...body, visibility: 'private' });
    expect((await json(res)).details).toEqual({ field: 'visibility', code: 'group_required' });
  });

  it('403 no_profile before onboarding', async () => {
    world.profiles = {};
    const res = await create(body);
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'no_profile' });
  });

  describe('with a group', () => {
    beforeEach(() => {
      world.group = baseGroup();
    });

    it('requires an active membership (checked inside the transaction)', async () => {
      world.members[USER_ID] = { role: 'member', status: 'pending' };
      const res = await create({ ...body, groupId: M_GROUP_ID });
      expect(res.status).toBe(403);
      expect((await json(res)).details).toMatchObject({ reason: 'group_membership_required', groupId: M_GROUP_ID });
      expect(callsWith('FROM (SELECT 1) one').every(([sql]) => client.query.mock.calls.some(([s]) => s === sql))).toBe(true);
      expect(callsWith('meetup:insert')).toHaveLength(0);
    });

    it('takes the group cap as default, refuses a bigger one and another sport', async () => {
      world.members[USER_ID] = { role: 'member', status: 'active' };
      let res = await create({ ...body, groupId: M_GROUP_ID });
      expect(res.status).toBe(201);
      expect(callsWith('meetup:insert')[0][1][22]).toBe(30);

      res = await create({ ...body, groupId: M_GROUP_ID, maxParticipants: 31 });
      expect((await json(res)).details).toEqual({ field: 'maxParticipants', code: 'too_many', max: 30 });

      res = await create({ ...body, sport: 'running', discipline: 'road', groupId: M_GROUP_ID });
      expect((await json(res)).details).toEqual({ field: 'sport', code: 'not_in_group' });
    });

    it('meetups of a private group are private', async () => {
      world.group = baseGroup({ visibility: 'private' });
      world.members[USER_ID] = { role: 'member', status: 'active' };
      let res = await create({ ...body, groupId: M_GROUP_ID, visibility: 'public' });
      expect((await json(res)).details).toEqual({ field: 'visibility', code: 'group_private' });
      res = await create({ ...body, groupId: M_GROUP_ID });
      expect(res.status).toBe(201);
      expect(callsWith('meetup:insert').at(-1)?.[1][23]).toBe('private');
    });

    it('unknown group → 400 groupId not_found', async () => {
      const res = await create({ ...body, groupId: OTHER_MEETUP_ID });
      expect((await json(res)).details).toEqual({ field: 'groupId', code: 'not_found' });
    });
  });
});

// ── RSVP, capacity and waitlist ───────────────────────────────────────────────

describe('PUT / DELETE /api/private/meetups/:id/rsvp', () => {
  const join = (userId: string) => {
    as(userId);
    world.profiles[userId] = true;
    return JOIN(req(`/api/private/meetups/${MEETUP_ID}/rsvp`, 'PUT'), mp());
  };
  const leave = (userId: string) => {
    as(userId);
    return LEAVE(req(`/api/private/meetups/${MEETUP_ID}/rsvp`, 'DELETE'), mp());
  };

  it('joins inside one transaction with the meetup row locked, and notifies the organiser', async () => {
    const res = await join(OTHER_USER_ID);
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data).toMatchObject({ meetupId: MEETUP_ID, status: 'signed_up', changed: true, waitlistPosition: null });
    expect(data.counts).toEqual({ signedUp: 2, guests: 0, waitlisted: 0, capacity: 10, seatsLeft: 8 });
    const [accessSql] = client.query.mock.calls.find(([s]) => String(s).includes('meetup:access')) as [string];
    expect(accessSql).toContain('FOR UPDATE OF m');
    const joinCall = client.query.mock.calls.find(([s]) => String(s).includes('meetup:join'));
    expect(joinCall?.[1]).toEqual([MEETUP_ID, OTHER_USER_ID, 'signed_up']);
    expect(notifications()).toEqual([
      {
        userId: USER_ID,
        type: 'meetup_participant_joined',
        actorId: OTHER_USER_ID,
        actionUrl: `/private/meetups/${MEETUP_ID}`,
        data: expect.objectContaining({ meetupId: MEETUP_ID, status: 'signed_up', title: 'Trail del sábado' }),
      },
    ]);
  });

  it('is idempotent: a repeat changes nothing and notifies nobody', async () => {
    await join(OTHER_USER_ID);
    vi.clearAllMocks();
    as(OTHER_USER_ID);
    const res = await JOIN(req('/x', 'PUT'), mp());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ status: 'signed_up', changed: false });
    expect(callsWith('meetup:join')).toHaveLength(0);
    expect(notifications()).toHaveLength(0);
    expect(world.participants.filter((x) => x.user_id === OTHER_USER_ID)).toHaveLength(1);
  });

  it('when full: 200 waitlisted with the position; waitlisted people do not take seats', async () => {
    world.meetup!.max_participants = 2;
    await join(OTHER_USER_ID);
    let res = await join(THIRD_USER_ID);
    expect(res.status).toBe(200);
    let body = await json(res);
    expect(body.message).toMatch(/waitlist/);
    expect(body.data).toMatchObject({ status: 'waitlisted', waitlistPosition: 1 });
    expect(body.data.counts).toEqual({ signedUp: 2, guests: 0, waitlisted: 1, capacity: 2, seatsLeft: 0 });
    res = await join(FOURTH_USER_ID);
    body = await json(res);
    expect(body.data).toMatchObject({ status: 'waitlisted', waitlistPosition: 2 });
    expect(notifications().at(-1)).toMatchObject({ type: 'meetup_participant_joined', data: expect.objectContaining({ status: 'waitlisted' }) });
  });

  it('a freed seat promotes the oldest waitlisted person in the same transaction', async () => {
    world.meetup!.max_participants = 2;
    await join(OTHER_USER_ID);
    await join(THIRD_USER_ID);
    await join(FOURTH_USER_ID);
    vi.clearAllMocks();
    const res = await leave(OTHER_USER_ID);
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ left: true, counts: { signedUp: 2, waitlisted: 1 } });
    expect(signedUp(world).map((x) => x.user_id)).toEqual([USER_ID, THIRD_USER_ID]);
    expect(waitlisted(world).map((x) => x.user_id)).toEqual([FOURTH_USER_ID]);
    expect(mockedTransaction).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls.some(([s]) => String(s).includes('meetup:promote'))).toBe(true);
    expect(notifications()).toEqual([expect.objectContaining({ userId: THIRD_USER_ID, type: 'meetup_waitlist_promoted' })]);
  });

  it('guests count toward capacity, and removing one promotes the waitlist', async () => {
    world.meetup!.max_participants = 3;
    await join(OTHER_USER_ID);
    as(OTHER_USER_ID);
    let res = await ADD_GUEST(req('/x', 'POST', { name: '  Luis ' }), mp());
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data.guest).toMatchObject({ name: 'Luis', addedBy: OTHER_USER_ID });
    expect(data.counts).toMatchObject({ signedUp: 2, guests: 1, seatsLeft: 0 });

    res = await join(THIRD_USER_ID);
    expect((await json(res)).data.status).toBe('waitlisted');

    // A guest never waits.
    as(USER_ID);
    res = await ADD_GUEST(req('/x', 'POST', { name: 'Marta' }), mp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'meetup_full' });

    // Someone else cannot remove Luis; the one who brought him can.
    as(THIRD_USER_ID);
    res = await REMOVE_GUEST(req('/x', 'DELETE'), mp({ guestId: data.guest.id }));
    expect(res.status).toBe(403);
    vi.clearAllMocks();
    as(OTHER_USER_ID);
    res = await REMOVE_GUEST(req('/x', 'DELETE'), mp({ guestId: data.guest.id }));
    expect(res.status).toBe(200);
    expect((await json(res)).data.counts).toMatchObject({ signedUp: 3, guests: 0, waitlisted: 0 });
    expect(notifications()).toEqual([expect.objectContaining({ userId: THIRD_USER_ID, type: 'meetup_waitlist_promoted' })]);
  });

  it('limits guests per plain participant and refuses waitlisted ones', async () => {
    world.meetup!.max_participants = 20;
    await join(OTHER_USER_ID);
    as(OTHER_USER_ID);
    for (const name of ['A', 'B', 'C']) expect((await ADD_GUEST(req('/x', 'POST', { name }), mp())).status).toBe(201);
    const res = await ADD_GUEST(req('/x', 'POST', { name: 'D' }), mp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'guest_limit', max: 3 });
    expect((await ADD_GUEST(req('/x', 'POST', { name: '' }), mp())).status).toBe(400);
    as(THIRD_USER_ID);
    expect((await ADD_GUEST(req('/x', 'POST', { name: 'E' }), mp())).status).toBe(403);
  });

  it('the organiser cannot leave', async () => {
    const res = await leave(USER_ID);
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'organizer_cannot_leave' });
    expect(callsWith('meetup:leave')).toHaveLength(0);
  });

  it('leaving when not in is a no-op; leaving takes my guests with me', async () => {
    let res = await leave(THIRD_USER_ID);
    expect((await json(res)).data).toMatchObject({ left: false });
    await join(OTHER_USER_ID);
    world.guests.push({ id: GUEST_ID, name: 'Luis', added_by: OTHER_USER_ID, attendance_status: 'signed_up', created_at: NOW });
    res = await leave(OTHER_USER_ID);
    expect((await json(res)).data.counts).toMatchObject({ signedUp: 1, guests: 0 });
  });

  it('cancelled → 409 meetup_cancelled; started → 409 meetup_closed', async () => {
    world.meetup!.status = 'cancelled';
    let res = await join(OTHER_USER_ID);
    expect((await json(res)).details).toEqual({ reason: 'meetup_cancelled' });
    world.meetup!.status = 'in_progress';
    res = await join(OTHER_USER_ID);
    expect((await json(res)).details).toEqual({ reason: 'meetup_closed', status: 'in_progress' });
    world.meetup!.status = 'scheduled';
    world.meetup!.starts_at = new Date('2026-12-01T09:00:00Z');
    res = await join(OTHER_USER_ID);
    expect(res.status).toBe(409);
  });

  it('private (group-only) meetups: non-members get 404, active members join', async () => {
    inGroup();
    world.meetup!.visibility = 'private';
    world.members[OTHER_USER_ID] = { role: 'member', status: 'pending' };
    let res = await join(OTHER_USER_ID);
    expect(res.status).toBe(404);
    expect((await json(res)).details).toEqual({ reason: 'meetup_not_found' });
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    res = await join(OTHER_USER_ID);
    expect((await json(res)).data.status).toBe('signed_up');
  });

  it('a meetup whose organiser blocked me is not found; nobody notifies a blocked organiser', async () => {
    world.blocks.add(`${USER_ID}|${OTHER_USER_ID}`);
    const res = await join(OTHER_USER_ID);
    expect(res.status).toBe(404);
  });

  it('400 on a malformed id', async () => {
    const res = await JOIN(req('/x', 'PUT'), routeParams({ id: 'nope' }));
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'id' });
  });
});

// ── Detail and participants ────────────────────────────────────────────────────

describe('GET /api/private/meetups/:idOrSlug', () => {
  it('returns the detail with permissions, join confirmation and block-filtered participants', async () => {
    inGroup({ show_join_confirmation: 'always' });
    addParticipant(world, OTHER_USER_ID);
    addParticipant(world, THIRD_USER_ID);
    world.blocks.add(`${USER_ID}|${THIRD_USER_ID}`);
    const res = await DETAIL(req(`/api/private/meetups/${MEETUP_ID}`), mp());
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data.group).toMatchObject({ id: M_GROUP_ID, slug: 'trail-vigo', showJoinConfirmation: 'always', membership: null });
    expect(data.permissions).toEqual({
      canEdit: true,
      canCancel: true,
      canReactivate: false,
      canManageAttendance: false,
      canJoin: false,
      canComment: true,
      canUploadImages: true,
    });
    expect(data.participants.map((x: { userId: string }) => x.userId)).toEqual([USER_ID, OTHER_USER_ID]);
    expect(data.participants[0].isOrganizer).toBe(true);
    expect(data.counts).toMatchObject({ signedUp: 3, capacity: 10, seatsLeft: 7 });
    expect(data.organizer).toMatchObject({ userId: USER_ID });
    expect(data.municipality).toMatchObject({ id: '36057', latitude: expect.any(Number) });
  });

  it('works by slug and hides it from people blocked by the organiser', async () => {
    as(OTHER_USER_ID);
    world.profiles[OTHER_USER_ID] = true;
    let res = await DETAIL(req('/x'), routeParams({ id: 'trail-del-sabado-aaaaaaaa' }));
    expect(res.status).toBe(200);
    expect((await json(res)).data.permissions).toMatchObject({ canEdit: false, canJoin: true });
    world.blocks.add(`${OTHER_USER_ID}|${USER_ID}`);
    res = await DETAIL(req('/x'), mp());
    expect(res.status).toBe(404);
  });

  it('conversationId: the meetup chat when I am a current member of it, else null', async () => {
    const CONVERSATION_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const chatMembers = new Set([USER_ID]);
    const handler = meetupHandler(world);
    const dispatch = (sql: string, params: unknown[]) =>
      sql.includes('meetup:conversation')
        ? { rows: chatMembers.has(params[1] as string) ? [{ id: CONVERSATION_ID }] : [] }
        : handler(sql, params);
    mockedQuery.mockImplementation(fakeDb(dispatch));
    client.query.mockImplementation(fakeDb(dispatch));

    let res = await DETAIL(req('/x'), mp());
    expect((await json(res)).data.conversationId).toBe(CONVERSATION_ID);
    const [sql, params] = callsWith('meetup:conversation')[0];
    expect(sql).toContain('cm.left_at IS NULL');
    expect(sql).toContain('WHERE c.meetup_id = $1');
    expect(params).toEqual([MEETUP_ID, USER_ID]);

    // A visitor of a public meetup (not in its chat) sees the detail without the chat.
    as(OTHER_USER_ID);
    world.profiles[OTHER_USER_ID] = true;
    res = await DETAIL(req('/x'), mp());
    expect(res.status).toBe(200);
    expect((await json(res)).data.conversationId).toBeNull();
  });

  it('participants list: waitlist order with positions, block-filtered', async () => {
    world.meetup!.max_participants = 1;
    addParticipant(world, OTHER_USER_ID, 'waitlisted');
    addParticipant(world, THIRD_USER_ID, 'waitlisted');
    world.blocks.add(`${USER_ID}|${OTHER_USER_ID}`);
    const res = await PARTICIPANTS(req('/x?status=waitlisted'), mp());
    const { data } = await json(res);
    expect(data.items).toEqual([expect.objectContaining({ userId: THIRD_USER_ID, waitlistPosition: 2, status: 'waitlisted' })]);
    const [sql, params] = callsWith('meetup:participants')[0];
    expect(sql).toContain('blocked_users');
    expect(params[2]).toBe('waitlisted');
    expect((await PARTICIPANTS(req('/x?status=maybe'), mp())).status).toBe(400);
  });
});

// ── PATCH ──────────────────────────────────────────────────────────────────────

describe('PATCH /api/private/meetups/:id', () => {
  const patch = (body: Record<string, unknown>, userId = USER_ID) => {
    as(userId);
    return PATCH(req('/x', 'PATCH', body), mp());
  };

  beforeEach(() => {
    addParticipant(world, OTHER_USER_ID);
    addParticipant(world, THIRD_USER_ID, 'waitlisted');
  });

  it('notifies everyone else when the time or place change', async () => {
    const res = await patch({ startsAt: '2026-12-06T08:30:00Z', meetingPointName: 'Castrelos' });
    expect(res.status).toBe(200);
    expect(world.meetup!.starts_at.toISOString()).toBe('2026-12-06T08:30:00.000Z');
    const sent = notifications();
    expect(sent.map((n) => n.userId).sort()).toEqual([OTHER_USER_ID, THIRD_USER_ID].sort());
    expect(sent[0]).toMatchObject({
      type: 'meetup_updated',
      actorId: USER_ID,
      data: expect.objectContaining({ changes: ['startsAt', 'meetingPoint'], startsAt: '2026-12-06T08:30:00.000Z' }),
    });
  });

  it('a title or description change notifies nobody', async () => {
    const res = await patch({ title: 'Trail largo', description: 'Llevad frontal' });
    expect(res.status).toBe(200);
    expect(world.meetup!.title).toBe('Trail largo');
    expect(notifications()).toHaveLength(0);
  });

  it('validates the merged meetup', async () => {
    const cases: [Record<string, unknown>, Record<string, unknown>][] = [
      [{ startsAt: '2026-11-30T08:30:00Z' }, { field: 'startsAt', code: 'past' }],
      [{ discipline: 'road' }, { field: 'discipline', code: 'mismatch' }],
      [{ sport: 'running' }, { field: 'sport', code: 'immutable' }],
      [{ groupId: M_GROUP_ID }, { field: 'groupId', code: 'immutable' }],
      [{ paceMaxSecPerKm: 200 }, { field: 'paceMaxSecPerKm', code: 'range' }],
      [{ attributes: { no_drop: true } }, { field: 'attributes', code: 'invalid' }],
      [{ timezone: 'Bad/Zone' }, { field: 'timezone', code: 'invalid' }],
      [{ maxParticipants: null }, { field: 'maxParticipants', code: 'invalid' }],
      [{ maxParticipants: 1 }, { field: 'maxParticipants', code: 'below_occupied', occupied: 2 }],
      [{ visibility: 'private' }, { field: 'visibility', code: 'group_required' }],
      [{ routeId: OTHER_MEETUP_ID }, { field: 'routeId', code: 'not_found' }],
    ];
    for (const [body, details] of cases) {
      const res = await patch(body);
      expect(res.status).toBe(400);
      expect((await json(res)).details).toEqual(details);
    }
    expect(callsWith('meetup:update')).toHaveLength(0);
  });

  it('raising the cap promotes the waitlist', async () => {
    world.meetup!.max_participants = 2;
    const res = await patch({ maxParticipants: 5 });
    expect(res.status).toBe(200);
    expect(waitlisted(world)).toHaveLength(0);
    expect(notifications()).toEqual([expect.objectContaining({ userId: THIRD_USER_ID, type: 'meetup_waitlist_promoted' })]);
  });

  it('only the organiser or group owner / admins edit, and only while scheduled', async () => {
    inGroup();
    world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
    let res = await patch({ title: 'Otro título' }, OTHER_USER_ID);
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_meetup_manager' });
    world.members[OTHER_USER_ID] = { role: 'admin', status: 'active' };
    res = await patch({ title: 'Otro título' }, OTHER_USER_ID);
    expect(res.status).toBe(200);
    world.meetup!.status = 'in_progress';
    res = await patch({ title: 'Tarde' });
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'meetup_not_editable', status: 'in_progress' });
  });
});

// ── Cancel / reactivate / start / finish / attendance ──────────────────────────

describe('lifecycle', () => {
  beforeEach(() => {
    addParticipant(world, OTHER_USER_ID);
    addParticipant(world, THIRD_USER_ID, 'waitlisted');
  });

  it('cancel requires a reason and notifies everyone else; a repeat only edits the reason', async () => {
    let res = await CANCEL(req('/x', 'POST', { reason: ' ' }), mp());
    expect((await json(res)).details).toEqual({ field: 'reason', code: 'required' });
    res = await CANCEL(req('/x', 'POST', { reason: 'Alerta naranja por lluvia' }), mp());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ meetupId: MEETUP_ID, status: 'cancelled', changed: true });
    expect(world.meetup).toMatchObject({ status: 'cancelled', cancelled_by: USER_ID });
    expect(notifications().map((n) => [n.userId, n.type, n.data.reason])).toEqual([
      [OTHER_USER_ID, 'meetup_cancelled', 'Alerta naranja por lluvia'],
      [THIRD_USER_ID, 'meetup_cancelled', 'Alerta naranja por lluvia'],
    ]);
    vi.clearAllMocks();
    res = await CANCEL(req('/x', 'POST', { reason: 'Mucha lluvia' }), mp());
    expect((await json(res)).data.changed).toBe(false);
    expect(world.meetup!.cancellation_reason).toBe('Mucha lluvia');
    expect(notifications()).toHaveLength(0);
  });

  it('participants cannot cancel', async () => {
    as(OTHER_USER_ID);
    const res = await CANCEL(req('/x', 'POST', { reason: 'Me apetece' }), mp());
    expect(res.status).toBe(403);
  });

  it('reactivate while the start is ahead notifies; in the past → 409', async () => {
    Object.assign(world.meetup!, { status: 'cancelled', cancelled_at: NOW, cancellation_reason: 'x' });
    let res = await REACTIVATE(req('/x', 'POST'), mp());
    expect((await json(res)).data).toEqual({ meetupId: MEETUP_ID, status: 'scheduled', changed: true });
    expect(notifications().map((n) => n.type)).toEqual(['meetup_reactivated', 'meetup_reactivated']);
    Object.assign(world.meetup!, { status: 'cancelled', starts_at: new Date('2026-11-30T08:00:00Z') });
    res = await REACTIVATE(req('/x', 'POST'), mp());
    expect((await json(res)).details).toEqual({ reason: 'meetup_in_past' });
  });

  it('start: not too early; closes the roll call; finish closes the meetup', async () => {
    let res = await START(req('/x', 'POST'), mp());
    expect((await json(res)).details).toEqual({ reason: 'too_early' });
    vi.setSystemTime(new Date('2026-12-05T08:00:00Z'));
    world.participants.find((x) => x.user_id === USER_ID)!.attendance_status = 'present';
    res = await START(req('/x', 'POST'), mp());
    expect((await json(res)).data).toMatchObject({ status: 'in_progress', changed: true, startedAt: '2026-12-05T08:00:00.000Z' });
    expect(world.participants.map((x) => [x.user_id, x.attendance_status])).toEqual([
      [USER_ID, 'completed'],
      [OTHER_USER_ID, 'no_show'],
      [THIRD_USER_ID, 'signed_up'],
    ]);
    res = await START(req('/x', 'POST'), mp());
    expect((await json(res)).data.changed).toBe(false);
    res = await FINISH(req('/x', 'POST'), mp());
    expect((await json(res)).data).toMatchObject({ status: 'finished', changed: true });
    res = await START(req('/x', 'POST'), mp());
    expect((await json(res)).details).toEqual({ reason: 'meetup_finished' });
  });

  it('attendance: window, waitlisted, guests', async () => {
    const mark = (body: Record<string, unknown>) => ATTENDANCE(req('/x', 'PATCH', body), mp());
    let res = await mark({ userId: OTHER_USER_ID, status: 'present' });
    expect((await json(res)).details).toEqual({ reason: 'attendance_window_closed' });
    vi.setSystemTime(new Date('2026-12-05T08:00:00Z'));
    res = await mark({ userId: OTHER_USER_ID, status: 'present' });
    expect((await json(res)).data).toEqual({ userId: OTHER_USER_ID, guestId: null, attendanceStatus: 'present' });
    res = await mark({ userId: THIRD_USER_ID, status: 'present' });
    expect((await json(res)).details).toEqual({ reason: 'participant_waitlisted' });
    res = await mark({ guestId: GUEST_ID, status: 'present' });
    expect((await json(res)).details).toEqual({ reason: 'guest_not_found' });
    expect((await mark({ status: 'present' })).status).toBe(400);
    expect((await mark({ userId: OTHER_USER_ID, status: 'here' })).status).toBe(400);
    inGroup({ attendance_enabled: false });
    res = await mark({ userId: OTHER_USER_ID, status: 'present' });
    expect((await json(res)).details).toEqual({ reason: 'attendance_disabled' });
  });
});

// ── Comments ───────────────────────────────────────────────────────────────────

describe('comments', () => {
  beforeEach(() => {
    addParticipant(world, OTHER_USER_ID);
    addParticipant(world, THIRD_USER_ID);
  });
  const post = (userId: string, body: Record<string, unknown>) => {
    as(userId);
    return COMMENT(req('/x', 'POST', body), mp());
  };

  it('posts, notifies organiser and replied-to author, and lists block-filtered pages', async () => {
    let res = await post(THIRD_USER_ID, { content: '¿Llevamos frontal?' });
    expect(res.status).toBe(201);
    const first = (await json(res)).data;
    expect(notifications()).toEqual([
      expect.objectContaining({
        userId: USER_ID,
        type: 'meetup_comment',
        actionUrl: `/private/meetups/${MEETUP_ID}#comments`,
        data: expect.objectContaining({ commentId: first.id, reply: false }),
      }),
    ]);

    vi.clearAllMocks();
    res = await post(OTHER_USER_ID, { content: 'Sí', replyToId: first.id });
    expect(res.status).toBe(201);
    expect(notifications().map((n) => [n.userId, n.data.reply])).toEqual([
      [USER_ID, false],
      [THIRD_USER_ID, true],
    ]);

    world.blocks.add(`${USER_ID}|${THIRD_USER_ID}`);
    as(USER_ID);
    res = await COMMENTS(req('/x?limit=1'), mp());
    const page = (await json(res)).data;
    expect(page.items.map((c: { author: { userId: string } }) => c.author.userId)).toEqual([OTHER_USER_ID]);
    expect(page.items[0].canDelete).toBe(true);
    const [sql, params] = callsWith('meetup:comments')[0];
    expect(sql).toContain('blocked_users');
    expect(params[4]).toBe(2);

    const cursor = encodeCursor({ k: '2026-12-01T10:00:00.000000Z', id: first.id });
    await COMMENTS(req(`/x?cursor=${cursor}`), mp());
    expect(callsWith('meetup:comments')[1][1].slice(2, 4)).toEqual(['2026-12-01T10:00:00.000000Z', first.id]);
    expect((await COMMENTS(req('/x?cursor=bad!'), mp())).status).toBe(400);
  });

  it('a reply must belong to the same meetup', async () => {
    world.comments.push({ id: COMMENT_ID, meetup_id: OTHER_MEETUP_ID, user_id: OTHER_USER_ID, content: 'x', reply_to_id: null, created_at: NOW });
    const res = await post(THIRD_USER_ID, { content: 'Hola', replyToId: COMMENT_ID });
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'replyToId', code: 'not_found' });
  });

  it('validates content and who can write', async () => {
    expect((await post(THIRD_USER_ID, { content: '   ' })).status).toBe(400);
    world.profiles[FOURTH_USER_ID] = true;
    const res = await post(FOURTH_USER_ID, { content: 'Hola' });
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_participant' });
  });

  it('the author or the organiser delete; others cannot', async () => {
    world.comments.push({ id: COMMENT_ID, meetup_id: MEETUP_ID, user_id: THIRD_USER_ID, content: 'x', reply_to_id: null, created_at: NOW });
    as(OTHER_USER_ID);
    let res = await DELETE_COMMENT(req('/x', 'DELETE'), mp({ commentId: COMMENT_ID }));
    expect(res.status).toBe(403);
    as(USER_ID);
    res = await DELETE_COMMENT(req('/x', 'DELETE'), mp({ commentId: COMMENT_ID }));
    expect((await json(res)).data).toEqual({ id: COMMENT_ID, deleted: true });
    expect(world.comments).toHaveLength(0);
    res = await DELETE_COMMENT(req('/x', 'DELETE'), mp({ commentId: COMMENT_ID }));
    expect((await json(res)).details).toEqual({ reason: 'comment_not_found' });
  });
});

// ── Lists ──────────────────────────────────────────────────────────────────────

describe('lists', () => {
  const searchCall = () => callsWith('meetup:search')[0];

  it('private list excludes cancelled by default and passes filters as parameters', async () => {
    world.searchRows = [{ ...detailRow(world), my_status: 'signed_up' }];
    const res = await LIST(req("/api/private/meetups?sport=trail&discipline=short&level=beginner&going=true&groupId=" + M_GROUP_ID), noParams);
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data.items[0]).toMatchObject({
      id: MEETUP_ID,
      myStatus: 'signed_up',
      isOrganizer: true,
      counts: { signedUp: 1, guests: 0, waitlisted: 0, capacity: 10, seatsLeft: 9 },
      startsAt: FUTURE.toISOString(),
      distanceKm: 15.5,
    });
    const [sql, params] = searchCall();
    expect(sql).toContain("m.status <> 'cancelled'");
    expect(sql).toContain('ORDER BY m.starts_at ASC, m.id ASC');
    expect(params.slice(0, 5)).toEqual([USER_ID, 'trail', 'short', 'beginner', M_GROUP_ID]);
    expect(params[15]).toBe(false); // includeCancelled
    expect(params[16]).toBe(true); // going
  });

  it('includeCancelled only for organiser views; bad filters → 400', async () => {
    let res = await LIST(req('/api/private/meetups?includeCancelled=true'), noParams);
    expect((await json(res)).details).toEqual({ field: 'includeCancelled' });
    res = await LIST(req('/api/private/meetups?organized=true&includeCancelled=true'), noParams);
    expect(res.status).toBe(200);
    expect(searchCall()[1][15]).toBe(true);
    for (const q of ['sport=golf', 'discipline=ultra&sport=running', 'from=ayer', 'past=true&from=2026-12-01', 'radiusKm=5', 'groupId=x']) {
      expect((await LIST(req(`/api/private/meetups?${q}`), noParams)).status).toBe(400);
    }
  });

  it('day bounds are read in the timezone (to is inclusive); past lists newest first', async () => {
    await LIST(req('/api/private/meetups?from=2026-12-05&to=2026-12-05'), noParams);
    expect(searchCall()[1].slice(8, 10)).toEqual(['2026-12-04T23:00:00.000Z', '2026-12-05T23:00:00.000Z']);
    vi.clearAllMocks();
    await LIST(req('/api/private/meetups?past=true'), noParams);
    expect(searchCall()[0]).toContain('ORDER BY m.starts_at DESC, m.id DESC');
  });

  it('public list: only public meetups, never cancelled, no personal filters', async () => {
    world.searchRows = [detailRow(world)];
    let res = await PUBLIC_LIST(makeRequest('/api/public/meetups?sport=trail'));
    const { data } = await json(res);
    expect(data.items[0]).toMatchObject({ id: MEETUP_ID, organizerName: 'Ana' });
    expect(data.items[0]).not.toHaveProperty('myStatus');
    const [sql, params] = searchCall();
    expect(sql).toContain("m.visibility = 'public'");
    expect(sql).toContain("g.is_active AND g.visibility = 'public'");
    expect(sql).not.toContain('mine.');
    expect(params[0]).toBeNull();
    expect(params[15]).toBe(false);
    for (const q of ['going=true', 'organized=true', 'includeCancelled=true']) {
      res = await PUBLIC_LIST(makeRequest(`/api/public/meetups?${q}`));
      expect(res.status).toBe(400);
    }
  });

  it('defaults: myGroups and excludeGoing go as false', async () => {
    await LIST(req('/api/private/meetups'), noParams);
    const params = searchCall()[1];
    expect(params).toHaveLength(20);
    expect(params.slice(18, 20)).toEqual([false, false]);
  });

  it('myGroups=true: upcoming, scheduled meetups of my active groups, under the usual visibility', async () => {
    world.searchRows = [{ ...detailRow(world), group_id: M_GROUP_ID, my_status: null }];
    const res = await LIST(req('/api/private/meetups?myGroups=true&sport=trail'), noParams);
    expect(res.status).toBe(200);
    expect((await json(res)).data.items).toHaveLength(1);
    const [sql, params] = searchCall();
    expect(params[18]).toBe(true);
    expect(params[19]).toBe(false);
    expect(params[13]).toBe(NOW.toISOString());
    // One query: my membership comes from the `gm` join on the meetup's group, active only.
    expect(sql).toContain('LEFT JOIN group_members gm ON gm.group_id = m.group_id AND gm.user_id = $1::uuid');
    const myGroupsSql = sql.slice(sql.indexOf('NOT $19::boolean'), sql.indexOf('NOT $20::boolean'));
    expect(myGroupsSql).toContain("m.group_id IS NOT NULL AND g.is_active AND gm.status = 'active'");
    expect(myGroupsSql).toContain("m.status = 'scheduled' AND m.starts_at >= $14::timestamptz");
    // Cancelled stay out and private visibility still applies on top.
    expect(sql).toContain("($16::boolean OR m.status <> 'cancelled')");
    expect(params[15]).toBe(false);
    expect(sql).toContain("OR (g.is_active AND gm.status = 'active')");
    expect(sql).toContain('blocked_users');
    expect(sql).toContain('ORDER BY m.starts_at ASC, m.id ASC');
    expect(callsWith('group_members').every(([s]) => s.includes('meetup:search'))).toBe(true);
  });

  it('excludeGoing=true leaves out the meetups I am signed up or waitlisted for', async () => {
    await LIST(req('/api/private/meetups?myGroups=true&excludeGoing=true'), noParams);
    const [sql, params] = searchCall();
    expect(params.slice(18, 20)).toEqual([true, true]);
    expect(sql).toContain("(NOT $20::boolean OR mine.user_id IS NULL)");
    vi.clearAllMocks();
    await LIST(req('/api/private/meetups?myGroups=true'), noParams);
    expect(searchCall()[1][19]).toBe(false);
  });

  it('myGroups / excludeGoing: 400 on bad values and contradictions; private tier only', async () => {
    for (const [q, field] of [
      ['myGroups=yes', 'myGroups'],
      ['myGroups=true&past=true', 'myGroups'],
      ['myGroups=true&organized=true&includeCancelled=true', 'myGroups'],
      ['excludeGoing=1', 'excludeGoing'],
      ['excludeGoing=true&going=true', 'excludeGoing'],
    ]) {
      const res = await LIST(req(`/api/private/meetups?${q}`), noParams);
      expect(res.status).toBe(400);
      expect((await json(res)).details).toEqual({ field });
    }
    for (const q of ['myGroups=true', 'excludeGoing=true']) {
      const res = await PUBLIC_LIST(makeRequest(`/api/public/meetups?${q}`));
      expect(res.status).toBe(400);
    }
    expect(callsWith('meetup:search')).toHaveLength(0);
    // The public query still binds both flags (as false), so every parameter has a type.
    await PUBLIC_LIST(makeRequest('/api/public/meetups'));
    const [sql, params] = searchCall();
    expect(params.slice(18, 20)).toEqual([false, false]);
    expect(sql).toContain('(NOT $19::boolean OR FALSE)');
    expect(sql).toContain('(NOT $20::boolean OR FALSE)');
  });

  it('public detail hides private / group-only meetups (SQL condition) and 404s unknown ones', async () => {
    let res = await PUBLIC_DETAIL(makeRequest('/x'), { params: Promise.resolve({ idOrSlug: MEETUP_ID }) });
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data).not.toHaveProperty('participants');
    expect(data.organizerName).toBe('Ana');
    const [sql] = callsWith('meetup:detail')[0];
    expect(sql).toContain("m.visibility = 'public'");
    world.meetup = null;
    res = await PUBLIC_DETAIL(makeRequest('/x'), { params: Promise.resolve({ idOrSlug: 'no-existe' }) });
    expect(res.status).toBe(404);
  });
});

describe('meetup chat membership sync (same transaction)', () => {
  const inTx = (tag: string) =>
    client.query.mock.calls.filter(([sql]) => String(sql).includes(`/* chat:${tag} */`)).map(([, params]) => params as unknown[]);

  it('creating a meetup creates its chat with the organiser and the group managers', async () => {
    world.meetup = null;
    world.participants = [];
    const res = await CREATE(
      req('/api/private/meetups', 'POST', {
        sport: 'trail',
        discipline: 'short',
        title: 'Trail del sábado',
        startsAt: '2026-12-05T08:30:00Z',
        timezone: 'Europe/Madrid',
        municipalityId: '36057',
        distanceKm: 15.5,
        elevationGainM: 600,
      }),
      noParams
    );
    expect(res.status).toBe(201);
    const [ensure] = inTx('ensure-meetups');
    const [sync] = inTx('sync-meetups');
    expect(ensure[0]).toHaveLength(1);
    expect(sync).toEqual([ensure[0], null]);
  });

  it('RSVP join (signed up or waitlisted) and leave resync only that person', async () => {
    as(OTHER_USER_ID);
    world.profiles[OTHER_USER_ID] = true;
    await JOIN(req('/x', 'PUT'), mp());
    expect(inTx('sync-meetups')).toEqual([[[MEETUP_ID], [OTHER_USER_ID]]]);
    vi.clearAllMocks();
    as(OTHER_USER_ID);
    await LEAVE(req('/x', 'DELETE'), mp());
    expect(inTx('sync-meetups')).toEqual([[[MEETUP_ID], [OTHER_USER_ID]]]);
    // An idempotent repeat syncs nothing.
    vi.clearAllMocks();
    as(OTHER_USER_ID);
    await LEAVE(req('/x', 'DELETE'), mp());
    expect(inTx('sync-meetups')).toEqual([]);
  });

  it('cancel / reactivate keep the members and post a system message', async () => {
    await CANCEL(req('/x', 'POST', { reason: 'Alerta naranja por lluvia' }), mp());
    expect(inTx('lock-meetup-conversations')).toEqual([[[MEETUP_ID]]]);
    expect(inTx('sync-meetups')).toEqual([]);
    vi.clearAllMocks();
    await REACTIVATE(req('/x', 'POST'), mp());
    expect(inTx('lock-meetup-conversations')).toEqual([[[MEETUP_ID]]]);
  });
});

// ── Block 12: prefill from the route ─────────────────────────────────────────

describe('meetups on a route take its stats for the empty fields', () => {
  const routeStats = { distance_km: '21.30', elevation_gain_m: 950, estimated_minutes: 205 };
  const base = {
    sport: 'trail',
    title: 'Trail del sábado',
    startsAt: '2026-12-05T08:30:00Z',
    municipalityId: '36057',
  };

  beforeEach(() => {
    const handler = meetupHandler(world);
    const dispatch = (sql: string, params: unknown[]) =>
      sql.includes('meetup:route-defaults')
        ? { rows: params[0] === ROUTE_ID ? [routeStats] : [] }
        : handler(sql, params);
    mockedQuery.mockImplementation(fakeDb(dispatch));
    client.query.mockImplementation(fakeDb(dispatch));
  });

  it('create: distance, elevation and the sport’s time come from the route', async () => {
    world.meetup = null;
    const res = await CREATE(req('/api/private/meetups', 'POST', { ...base, routeId: ROUTE_ID }), noParams);
    expect(res.status).toBe(201);
    const [, params] = callsWith('meetup:insert')[0];
    expect(params.slice(15, 18)).toEqual([21.3, 950, 205]);
    const [sql, lookup] = callsWith('meetup:route-defaults')[0];
    expect(sql).toContain('deleted_at IS NULL');
    expect(lookup).toEqual([ROUTE_ID, 'trail']);
  });

  it('create: what the organiser typed wins; without a route nothing is looked up', async () => {
    world.meetup = null;
    await CREATE(req('/api/private/meetups', 'POST', { ...base, routeId: ROUTE_ID, distanceKm: 18, elevationGainM: 800 }), noParams);
    expect(callsWith('meetup:insert')[0][1].slice(15, 18)).toEqual([18, 800, 205]);
    vi.clearAllMocks();
    const res = await CREATE(req('/api/private/meetups', 'POST', base), noParams);
    expect((await json(res)).details).toEqual({ field: 'distanceKm', code: 'required' });
    expect(callsWith('meetup:route-defaults')).toHaveLength(0);
  });

  it('edit: choosing a route fills only the empty fields', async () => {
    world.meetup!.distance_km = '10.00';
    world.meetup!.elevation_gain_m = 400;
    world.meetup!.estimated_minutes = null;
    const res = await PATCH(req('/x', 'PATCH', { routeId: ROUTE_ID }), mp());
    expect(res.status).toBe(200);
    expect(callsWith('meetup:update')[0][1].slice(11, 14)).toEqual([10, 400, 205]);
  });
});
