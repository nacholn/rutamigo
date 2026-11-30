import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET as LIST, POST as CREATE } from '@/app/api/private/meetup-series/route';
import { GET as DETAIL, PATCH } from '@/app/api/private/meetup-series/[id]/route';
import { POST as PAUSE } from '@/app/api/private/meetup-series/[id]/pause/route';
import { POST as RESUME } from '@/app/api/private/meetup-series/[id]/resume/route';
import { POST as END } from '@/app/api/private/meetup-series/[id]/end/route';
import { GET as MEETUP_DETAIL, PATCH as MEETUP_PATCH } from '@/app/api/private/meetups/[id]/route';
import { GET as MEETUP_LIST } from '@/app/api/private/meetups/route';
import { generateSeriesOccurrences } from '@/lib/meetup-series';
import { authHeaders, fakeDb, makeRequest, noParams, notificationInserts, OTHER_USER_ID, routeParams, THIRD_USER_ID, USER_ID } from '../../helpers';
import {
  baseSeries,
  join,
  newSeriesWorld,
  occurrencesOf,
  S_GROUP_ID,
  S_NOW,
  SERIES_ID,
  seriesHandler,
  type SWorld,
} from '../../series-fakes';
import { detailRow, MEETUP_ID, meetupHandler, newMeetupWorld, ROUTE_ID, type MWorld } from '../../meetup-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

let world: SWorld;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const notifications = () =>
  notificationInserts(allCalls()).map((p) => ({
    userId: p[0],
    type: p[1],
    actorId: p[2],
    data: JSON.parse(p[6] as string),
  }));

const as = (userId: string) => getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });
const sp = routeParams({ id: SERIES_ID });
// `any` on purpose: response bodies are asserted loosely with toMatchObject.
const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; error?: string; details?: any };

function useHandler(handler: (sql: string, params: unknown[]) => unknown) {
  const dispatch = fakeDb(handler as never);
  mockedQuery.mockImplementation(dispatch);
  client.query.mockImplementation(dispatch);
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(S_NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  as(USER_ID);
  world = newSeriesWorld();
  world.profiles[OTHER_USER_ID] = true;
  world.profiles[THIRD_USER_ID] = true;
  world.members[OTHER_USER_ID] = { role: 'member', status: 'active' };
  world.members[THIRD_USER_ID] = { role: 'member', status: 'active' };
  useHandler((sql, params) => seriesHandler(world)(sql, params));
});

afterEach(() => {
  vi.useRealTimers();
});

const body = (overrides: Record<string, unknown> = {}) => ({
  groupId: S_GROUP_ID,
  template: { sport: 'trail', title: 'Trail de los martes', municipalityId: '36057', distanceKm: 12, elevationGainM: 400 },
  recurrence: { weekdays: [2, 4], localTime: '19:00', startsOn: '2026-12-01' },
  ...overrides,
});

/** A stored series with its first occurrences (Tue/Thu 19:00: 12-01, 12-03, 12-08, 12-10, 12-15). */
async function seed(overrides: Parameters<typeof baseSeries>[0] = {}) {
  world.series.push(baseSeries(overrides));
  await generateSeriesOccurrences(S_NOW);
  return occurrencesOf(world);
}

// ── Auth ───────────────────────────────────────────────────────────────────────

describe('auth', () => {
  it('answers 401 without a token and touches no data', async () => {
    const anon = (method = 'GET', b?: unknown) => req('/x', method, b, false);
    const responses = await Promise.all([
      LIST(anon(), noParams),
      CREATE(anon('POST', {}), noParams),
      DETAIL(anon(), sp),
      PATCH(anon('PATCH', {}), sp),
      PAUSE(anon('POST'), sp),
      RESUME(anon('POST'), sp),
      END(anon('POST', {}), sp),
    ]);
    expect(responses.map((r) => r.status)).toEqual(responses.map(() => 401));
    expect(callsWith('/* series:')).toHaveLength(0);
  });
});

// ── Create ─────────────────────────────────────────────────────────────────────

describe('POST /meetup-series', () => {
  it('a group owner creates it and the first occurrences are generated with the organiser in', async () => {
    const res = await CREATE(req('/api/private/meetup-series', 'POST', body()), noParams);
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data).toMatchObject({
      id: SERIES_ID,
      group: { id: S_GROUP_ID, slug: 'trail-vigo' },
      rule: { frequency: 'weekly', intervalWeeks: 1, weekdays: [2, 4], localTime: '19:00', startsOn: '2026-12-01' },
      isActive: true,
      permissions: { canEdit: true, canPause: true, canResume: false, canEnd: true },
      template: { sport: 'trail', title: 'Trail de los martes', maxParticipants: 30, visibility: 'public' },
    });
    const occ = occurrencesOf(world);
    expect(occ.map((m) => m.series_occurrence_date)).toEqual(['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10', '2026-12-15']);
    expect(occ[0].starts_at.toISOString()).toBe('2026-12-01T18:00:00.000Z');
    expect(occ.every((m) => m.participants.length === 1 && m.participants[0].user_id === USER_ID)).toBe(true);
    expect(data.occurrences).toHaveLength(5);
    expect(data.nextOccurrence).toMatchObject({ id: occ[0].id, startsAt: '2026-12-01T18:00:00.000Z' });
    // Values travel as parameters, never inside the SQL.
    const [sql, params] = callsWith('/* series:insert */')[0];
    expect(sql).not.toContain('Trail de los martes');
    expect(params).toContain('Trail de los martes');
    expect(notifications()).toHaveLength(0);
  });

  it('an admin may create; plain members and outsiders may not', async () => {
    world.members[OTHER_USER_ID] = { role: 'admin', status: 'active' };
    as(OTHER_USER_ID);
    expect((await CREATE(req('/x', 'POST', body()), noParams)).status).toBe(201);

    world.series = [];
    world.meetups = [];
    as(THIRD_USER_ID);
    const member = await CREATE(req('/x', 'POST', body()), noParams);
    expect(member.status).toBe(403);
    expect((await json(member)).details).toMatchObject({ reason: 'group_manager_required' });

    const outsider = '66666666-6666-4666-8666-666666666666';
    world.profiles[outsider] = true;
    as(outsider);
    expect((await CREATE(req('/x', 'POST', body()), noParams)).status).toBe(403);
    expect(world.series).toHaveLength(0);
  });

  it('a pending owner row is not enough', async () => {
    world.members[USER_ID] = { role: 'owner', status: 'pending' };
    expect((await CREATE(req('/x', 'POST', body()), noParams)).status).toBe(403);
  });

  it('answers 400 per invalid field', async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ groupId: undefined }, 'groupId', 'required'],
      [{ template: undefined }, 'template', 'required'],
      [{ template: { ...body().template, title: 'ab' } }, 'title', 'too_short'],
      [{ template: { ...body().template, elevationGainM: undefined } }, 'elevationGainM', 'required'],
      [{ recurrence: { ...body().recurrence, weekdays: [] } }, 'weekdays', 'required'],
      [{ recurrence: { ...body().recurrence, intervalWeeks: 9 } }, 'intervalWeeks', 'out_of_range'],
      [{ recurrence: { ...body().recurrence, localTime: '25:00' } }, 'localTime', 'invalid'],
      [{ recurrence: { ...body().recurrence, startsOn: '2026-11-01' } }, 'startsOn', 'past'],
      [{ recurrence: { ...body().recurrence, horizonDays: 90 } }, 'horizonDays', 'out_of_range'],
    ];
    for (const [extra, field, code] of cases) {
      const res = await CREATE(req('/x', 'POST', body(extra)), noParams);
      expect(res.status).toBe(400);
      expect((await json(res)).details).toEqual({ field, code });
    }
    expect((await CREATE(req('/x', 'POST', 'nope'), noParams)).status).toBe(400);
  });

  it('applies the group rules (sport, cap, privacy)', async () => {
    const running = { ...body().template, sport: 'running' };
    let res = await CREATE(req('/x', 'POST', body({ template: running })), noParams);
    expect((await json(res)).details).toEqual({ field: 'sport', code: 'not_in_group' });
    res = await CREATE(req('/x', 'POST', body({ template: { ...body().template, maxParticipants: 31 } })), noParams);
    expect((await json(res)).details).toEqual({ field: 'maxParticipants', code: 'too_many', max: 30 });
    world.group.visibility = 'private';
    res = await CREATE(req('/x', 'POST', body({ template: { ...body().template, visibility: 'public' } })), noParams);
    expect((await json(res)).details).toEqual({ field: 'visibility', code: 'group_private' });
    res = await CREATE(req('/x', 'POST', body({ template: { ...body().template, municipalityId: '99999' } })), noParams);
    expect((await json(res)).details).toEqual({ field: 'municipalityId', code: 'not_found' });
  });

  it('needs a profile and an active group', async () => {
    delete world.profiles[USER_ID];
    let res = await CREATE(req('/x', 'POST', body()), noParams);
    expect((await json(res)).details).toEqual({ reason: 'no_profile' });
    world.profiles[USER_ID] = true;
    world.group.is_active = false;
    res = await CREATE(req('/x', 'POST', body()), noParams);
    expect((await json(res)).details).toEqual({ field: 'groupId', code: 'not_found' });
  });
});

// ── Generation ─────────────────────────────────────────────────────────────────

describe('generateSeriesOccurrences', () => {
  it('is idempotent: a second run creates nothing and never duplicates', async () => {
    world.series.push(baseSeries());
    const first = await generateSeriesOccurrences(S_NOW);
    expect(first).toMatchObject({ series: 1, skipped: 0, created: 5 });
    const second = await generateSeriesOccurrences(S_NOW);
    expect(second).toMatchObject({ series: 1, created: 0 });
    expect(occurrencesOf(world)).toHaveLength(5);
    // The statement relies on the unique (series_id, date) and takes a lock per series.
    expect(callsWith('ON CONFLICT (series_id, series_occurrence_date) DO NOTHING').length).toBeGreaterThan(0);
    expect(callsWith('pg_try_advisory_xact_lock')[0][1]).toEqual([`meetup-series:${SERIES_ID}`]);
  });

  it('fills in only the missing dates and skips those that already started', async () => {
    await seed();
    world.meetups = world.meetups.filter((m) => m.series_occurrence_date !== '2026-12-08');
    const later = new Date('2026-12-01T18:30:00Z'); // the 12-01 occurrence already started
    world.meetups = world.meetups.filter((m) => m.series_occurrence_date !== '2026-12-01');
    const result = await generateSeriesOccurrences(later);
    expect(result.created).toBe(1);
    expect(occurrencesOf(world).map((m) => m.series_occurrence_date)).toEqual(['2026-12-03', '2026-12-08', '2026-12-10', '2026-12-15']);
  });

  it('skips a series another instance is working on', async () => {
    world.series.push(baseSeries());
    world.lockBusy = true;
    expect(await generateSeriesOccurrences(S_NOW)).toMatchObject({ series: 1, skipped: 1, created: 0 });
    expect(world.meetups).toHaveLength(0);
  });

  it('paused series, deactivated groups and departed creators generate nothing', async () => {
    world.series.push(baseSeries({ is_active: false, paused_at: S_NOW }));
    expect((await generateSeriesOccurrences(S_NOW)).series).toBe(0);
    world.series[0].is_active = true;
    world.series[0].paused_at = null;
    world.group.is_active = false;
    expect((await generateSeriesOccurrences(S_NOW)).series).toBe(0);
    world.group.is_active = true;
    delete world.members[USER_ID];
    expect(await generateSeriesOccurrences(S_NOW)).toMatchObject({ series: 1, created: 0 });
    expect(world.meetups).toHaveLength(0);
  });

  it('respects endsOn and the seat cap of the group', async () => {
    world.group.max_meetup_participants = 15;
    world.series.push(baseSeries({ ends_on: '2026-12-08', max_participants: 20 }));
    await generateSeriesOccurrences(S_NOW);
    const occ = occurrencesOf(world);
    expect(occ.map((m) => m.series_occurrence_date)).toEqual(['2026-12-01', '2026-12-03', '2026-12-08']);
    expect(occ.every((m) => m.max_participants === 15)).toBe(true);
  });
});

// ── Edit (scope = future) ──────────────────────────────────────────────────────

describe('PATCH /meetup-series/:id', () => {
  it('validates scope and the body', async () => {
    await seed();
    let res = await PATCH(req('/x', 'PATCH', { template: { title: 'Nuevo' } }), sp);
    expect((await json(res)).details).toEqual({ field: 'scope', code: 'required' });
    res = await PATCH(req('/x', 'PATCH', { scope: 'all' }), sp);
    expect((await json(res)).details).toEqual({ field: 'scope', code: 'invalid' });
    res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { sport: 'running' } }), sp);
    expect((await json(res)).details).toEqual({ field: 'sport', code: 'immutable' });
    res = await PATCH(req('/x', 'PATCH', { scope: 'future', recurrence: { weekdays: [9] } }), sp);
    expect((await json(res)).details).toEqual({ field: 'weekdays', code: 'invalid' });
    res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: 'x' }), sp);
    expect((await json(res)).details).toEqual({ field: 'template', code: 'invalid' });
    expect((await PATCH(req('/x', 'PATCH', { scope: 'future' }), routeParams({ id: 'bad' }))).status).toBe(400);
  });

  it('only managers edit; outsiders get 404', async () => {
    await seed();
    as(OTHER_USER_ID);
    let res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { title: 'Nuevo' } }), sp);
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'group_manager_required' });
    delete world.members[OTHER_USER_ID];
    res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { title: 'Nuevo' } }), sp);
    expect(res.status).toBe(404);
    expect(world.series[0].title).toBe('Trail de los martes');
  });

  it('regenerates empty occurrences with the new template', async () => {
    const before = await seed();
    const res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { title: 'Trail nuevo' } }), sp);
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data.applied).toEqual({ updated: 0, replaced: 5, cancelled: 0, created: 5 });
    expect(data.series.template.title).toBe('Trail nuevo');
    const after = occurrencesOf(world);
    expect(after.map((m) => m.series_occurrence_date)).toEqual(before.map((m) => m.series_occurrence_date));
    expect(after.every((m) => m.title === 'Trail nuevo')).toBe(true);
    expect(after.some((m) => before.some((b) => b.id === m.id))).toBe(false);
    expect(notifications()).toHaveLength(0);
  });

  it('updates occupied ones in place, cancels removed dates and leaves detached ones alone', async () => {
    const [tue1, thu3, tue8, , tue15] = await seed();
    join(world, tue1.id, OTHER_USER_ID);
    join(world, thu3.id, THIRD_USER_ID);
    tue8.series_detached = true;
    tue8.title = 'Solo esta';

    const res = await PATCH(
      req('/x', 'PATCH', {
        scope: 'future',
        template: { title: 'Trail nuevo' },
        recurrence: { weekdays: [2], localTime: '20:00' },
      }),
      sp
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data.applied).toEqual({ updated: 1, replaced: 2, cancelled: 1, created: 1 });

    const byDate = new Map(occurrencesOf(world).map((m) => [m.series_occurrence_date, m]));
    expect(byDate.get('2026-12-01')).toMatchObject({ id: tue1.id, title: 'Trail nuevo', status: 'scheduled' });
    expect(byDate.get('2026-12-01')?.starts_at.toISOString()).toBe('2026-12-01T19:00:00.000Z');
    expect(byDate.get('2026-12-03')).toMatchObject({ id: thu3.id, status: 'cancelled', cancellation_reason: 'series_changed' });
    expect(byDate.get('2026-12-08')).toMatchObject({ id: tue8.id, title: 'Solo esta', series_detached: true });
    expect(byDate.has('2026-12-10')).toBe(false);
    expect(byDate.get('2026-12-15')?.id).not.toBe(tue15.id);
    expect(byDate.get('2026-12-15')?.starts_at.toISOString()).toBe('2026-12-15T19:00:00.000Z');

    expect(notifications()).toEqual([
      expect.objectContaining({
        userId: OTHER_USER_ID,
        type: 'meetup_updated',
        actorId: USER_ID,
        data: expect.objectContaining({ meetupId: tue1.id, title: 'Trail nuevo', changes: ['startsAt'], seriesId: SERIES_ID }),
      }),
      expect.objectContaining({
        userId: THIRD_USER_ID,
        type: 'meetup_cancelled',
        data: expect.objectContaining({ meetupId: thu3.id, reason: 'series_changed', reasonCode: 'series_changed' }),
      }),
    ]);
  });

  it('never lowers a cap below the seats taken and promotes the queue when it rises', async () => {
    const [tue1, thu3] = await seed();
    tue1.max_participants = 2;
    join(world, tue1.id, OTHER_USER_ID);
    join(world, tue1.id, THIRD_USER_ID, 'waitlisted');
    thu3.max_participants = 20;
    join(world, thu3.id, OTHER_USER_ID);
    join(world, thu3.id, THIRD_USER_ID);

    const res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { maxParticipants: 25 } }), sp);
    expect(res.status).toBe(200);
    expect(tue1.max_participants).toBe(25);
    expect(tue1.participants.find((p) => p.user_id === THIRD_USER_ID)?.status).toBe('signed_up');
    expect(notifications()).toEqual([expect.objectContaining({ userId: THIRD_USER_ID, type: 'meetup_waitlist_promoted' })]);

    vi.clearAllMocks();
    useHandler((sql, params) => seriesHandler(world)(sql, params));
    await PATCH(req('/x', 'PATCH', { scope: 'future', template: { maxParticipants: 2 } }), sp);
    expect(thu3.max_participants).toBe(3);
  });

  it('does not move an occupied occurrence into the past', async () => {
    const [tue1] = await seed();
    join(world, tue1.id, OTHER_USER_ID);
    vi.setSystemTime(new Date('2026-12-01T17:30:00Z'));
    await PATCH(req('/x', 'PATCH', { scope: 'future', recurrence: { localTime: '09:00' } }), sp);
    expect(tue1.starts_at.toISOString()).toBe('2026-12-01T18:00:00.000Z');
  });
});

// ── Pause / resume / end ───────────────────────────────────────────────────────

describe('pause, resume and end', () => {
  it('pause stops generation, resume generates again (both idempotent)', async () => {
    await seed();
    let res = await PAUSE(req('/x', 'POST'), sp);
    expect((await json(res)).data).toEqual({ seriesId: SERIES_ID, isActive: false, changed: true });
    res = await PAUSE(req('/x', 'POST'), sp);
    expect((await json(res)).data.changed).toBe(false);
    expect(occurrencesOf(world)).toHaveLength(5);

    world.meetups = [];
    expect((await generateSeriesOccurrences(S_NOW)).series).toBe(0);

    res = await RESUME(req('/x', 'POST'), sp);
    expect((await json(res)).data).toEqual({ seriesId: SERIES_ID, isActive: true, changed: true, created: 5 });
    res = await RESUME(req('/x', 'POST'), sp);
    expect((await json(res)).data).toMatchObject({ changed: false, created: 0 });
  });

  it('only managers pause, resume or end', async () => {
    await seed();
    as(OTHER_USER_ID);
    expect((await PAUSE(req('/x', 'POST'), sp)).status).toBe(403);
    expect((await RESUME(req('/x', 'POST'), sp)).status).toBe(403);
    expect((await END(req('/x', 'POST', { endsOn: '2026-12-08' }), sp)).status).toBe(403);
    expect(world.series[0]).toMatchObject({ is_active: true, ends_on: null });
  });

  it('end deletes empty occurrences after the day and cancels occupied ones with a notification', async () => {
    const occ = await seed();
    join(world, occ[4].id, OTHER_USER_ID);
    const res = await END(req('/x', 'POST', { endsOn: '2026-12-08' }), sp);
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ seriesId: SERIES_ID, endsOn: '2026-12-08', deleted: 1, cancelled: 1 });
    expect(world.series[0].ends_on).toBe('2026-12-08');
    expect(occurrencesOf(world).map((m) => [m.series_occurrence_date, m.status])).toEqual([
      ['2026-12-01', 'scheduled'],
      ['2026-12-03', 'scheduled'],
      ['2026-12-08', 'scheduled'],
      ['2026-12-15', 'cancelled'],
    ]);
    expect(notifications()).toEqual([
      expect.objectContaining({ userId: OTHER_USER_ID, type: 'meetup_cancelled', data: expect.objectContaining({ reasonCode: 'series_ended' }) }),
    ]);
  });

  it('end validates the date', async () => {
    await seed();
    let res = await END(req('/x', 'POST', {}), sp);
    expect((await json(res)).details).toEqual({ field: 'endsOn', code: 'required' });
    res = await END(req('/x', 'POST', { endsOn: '2026-11-30' }), sp);
    expect((await json(res)).details).toEqual({ field: 'endsOn', code: 'past' });
    res = await END(req('/x', 'POST', { endsOn: '30/12/2026' }), sp);
    expect((await json(res)).details).toEqual({ field: 'endsOn', code: 'invalid' });
  });
});

// ── Read ───────────────────────────────────────────────────────────────────────

describe('GET /meetup-series', () => {
  it('managers see paused series; members only active ones; outsiders 403', async () => {
    await seed();
    world.series.push(baseSeries({ id: '5e5e5e5e-5e5e-4e5e-8e5e-000000000002', is_active: false, paused_at: S_NOW, title: 'Pausada' }));
    let res = await LIST(req(`/api/private/meetup-series?groupId=${S_GROUP_ID}`), noParams);
    expect((await json(res)).data.items.map((s: { title: string }) => s.title)).toEqual(['Trail de los martes', 'Pausada']);

    as(OTHER_USER_ID);
    res = await LIST(req(`/api/private/meetup-series?groupId=${S_GROUP_ID}`), noParams);
    const { data } = await json(res);
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({ id: SERIES_ID, rule: { weekdays: [2, 4] }, nextOccurrence: { startsAt: '2026-12-01T18:00:00.000Z' } });
    expect(data.nextCursor).toBeNull();

    delete world.members[OTHER_USER_ID];
    res = await LIST(req(`/api/private/meetup-series?groupId=${S_GROUP_ID}`), noParams);
    expect(res.status).toBe(403);
    expect((await json(res)).details).toMatchObject({ reason: 'group_membership_required' });
  });

  it('answers 400 on a bad group id or cursor and 404 on an inactive group', async () => {
    expect((await LIST(req('/api/private/meetup-series'), noParams)).status).toBe(400);
    expect((await LIST(req(`/api/private/meetup-series?groupId=${S_GROUP_ID}&cursor=zz`), noParams)).status).toBe(400);
    world.group.is_active = false;
    expect((await LIST(req(`/api/private/meetup-series?groupId=${S_GROUP_ID}`), noParams)).status).toBe(404);
  });

  it('detail: permissions per role, 404 for outsiders, paused for members, inactive group', async () => {
    await seed();
    as(OTHER_USER_ID);
    let res = await DETAIL(req('/x'), sp);
    const { data } = await json(res);
    expect(data.permissions).toEqual({ canEdit: false, canPause: false, canResume: false, canEnd: false });
    expect(data.occurrences[0]).toMatchObject({
      occurrenceDate: '2026-12-01',
      status: 'scheduled',
      detached: false,
      counts: { signedUp: 1, guests: 0, waitlisted: 0, capacity: 20, seatsLeft: 19 },
    });
    expect(data.organizer).toMatchObject({ userId: USER_ID });

    world.series[0].is_active = false;
    expect((await DETAIL(req('/x'), sp)).status).toBe(404);
    as(USER_ID);
    expect((await json(await DETAIL(req('/x'), sp))).data.permissions.canResume).toBe(true);
    world.group.is_active = false;
    res = await DETAIL(req('/x'), sp);
    expect(res.status).toBe(404);
    expect((await json(res)).details).toEqual({ reason: 'series_not_found' });
  });
});

// ── Backward compatibility of the meetup endpoints ──────────────────────────────

describe('meetup endpoints with series occurrences', () => {
  let mworld: MWorld;
  beforeEach(() => {
    mworld = newMeetupWorld();
    useHandler((sql, params) => meetupHandler(mworld)(sql, params));
  });
  const mp = routeParams({ id: MEETUP_ID });

  it('a one-off meetup answers series: null; an occurrence its series', async () => {
    let res = await MEETUP_DETAIL(req('/x'), mp);
    expect(res.status).toBe(200);
    expect((await json(res)).data.series).toBeNull();

    Object.assign(mworld.meetup as object, { series_id: SERIES_ID, series_detached: false });
    res = await MEETUP_DETAIL(req('/x'), mp);
    expect((await json(res)).data.series).toEqual({ id: SERIES_ID, detached: false });

    mworld.searchRows = [{ ...detailRow(mworld), my_status: 'signed_up' }];
    res = await MEETUP_LIST(req('/api/private/meetups'), noParams);
    expect((await json(res)).data.items[0].series).toEqual({ id: SERIES_ID, detached: false });
  });

  it('PATCH on an occurrence detaches it ("only this one")', async () => {
    const res = await MEETUP_PATCH(req('/x', 'PATCH', { title: 'Solo esta vez' }), mp);
    expect(res.status).toBe(200);
    const [sql] = callsWith('/* meetup:update */')[0];
    expect(sql).toContain('series_detached = (series_detached OR series_id IS NOT NULL)');
  });
});

// ── Route prefill (as for a meetup) ──────────────────────────────────────────────

describe('series on a route take its stats for the empty template fields', () => {
  const routeStats = { distance_km: '21.30', elevation_gain_m: 950, estimated_minutes: 205 };
  const OTHER_ROUTE_ID = '99999999-9999-4999-8999-999999999999';
  const routes = new Set([ROUTE_ID, OTHER_ROUTE_ID]);

  beforeEach(() => {
    useHandler((sql, params) => {
      if (sql.includes('meetup:route-defaults')) return { rows: routes.has(params[0] as string) ? [routeStats] : [] };
      if (sql.includes('/* meetup:route */')) return { rows: routes.has(params[0] as string) ? [{ id: params[0] }] : [] };
      return seriesHandler(world)(sql, params);
    });
  });

  const template = (overrides: Record<string, unknown> = {}) => ({
    sport: 'trail',
    title: 'Trail de los martes',
    municipalityId: '36057',
    ...overrides,
  });

  it('create: empty distance, elevation and time come from the route (lookup by sport)', async () => {
    const res = await CREATE(req('/api/private/meetup-series', 'POST', body({ template: template({ routeId: ROUTE_ID }) })), noParams);
    expect(res.status).toBe(201);
    const [, params] = callsWith('/* series:insert */')[0];
    expect(params[4]).toBe(ROUTE_ID);
    expect(params.slice(11, 14)).toEqual([21.3, 950, 205]);
    const [sql, lookup] = callsWith('meetup:route-defaults')[0];
    expect(sql).toContain('deleted_at IS NULL');
    expect(lookup).toEqual([ROUTE_ID, 'trail']);
  });

  it('create: what the manager typed wins; without a route nothing is looked up', async () => {
    let res = await CREATE(
      req('/api/private/meetup-series', 'POST', body({ template: template({ routeId: ROUTE_ID, distanceKm: 18, elevationGainM: 800 }) })),
      noParams
    );
    expect(res.status).toBe(201);
    expect(callsWith('/* series:insert */')[0][1].slice(11, 14)).toEqual([18, 800, 205]);
    vi.clearAllMocks();
    res = await CREATE(req('/api/private/meetup-series', 'POST', body({ template: template() })), noParams);
    expect((await json(res)).details).toEqual({ field: 'distanceKm', code: 'required' });
    expect(callsWith('meetup:route-defaults')).toHaveLength(0);
  });

  it('PATCH: a new route fills only the empty template fields', async () => {
    await seed({ distance_km: '10.00', elevation_gain_m: 400, estimated_minutes: null });
    const res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { routeId: ROUTE_ID } }), sp);
    expect(res.status).toBe(200);
    const [, lookup] = callsWith('meetup:route-defaults')[0];
    expect(lookup).toEqual([ROUTE_ID, 'trail']);
    const [, params] = callsWith('/* series:update */')[0];
    expect(params[2]).toBe(ROUTE_ID);
    expect(params.slice(9, 12)).toEqual([10, 400, 205]);
  });

  it('PATCH: no lookup when the route does not change (or is not sent)', async () => {
    await seed({ route_id: ROUTE_ID, distance_km: '10.00', elevation_gain_m: 400, estimated_minutes: null });
    let res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { routeId: ROUTE_ID, title: 'Nuevo' } }), sp);
    expect(res.status).toBe(200);
    res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { title: 'Otro' } }), sp);
    expect(res.status).toBe(200);
    expect(callsWith('meetup:route-defaults')).toHaveLength(0);
    expect(callsWith('/* series:update */').at(-1)?.[1].slice(9, 12)).toEqual([10, 400, null]);

    // Switching to another route fills the still-empty time only.
    res = await PATCH(req('/x', 'PATCH', { scope: 'future', template: { routeId: OTHER_ROUTE_ID } }), sp);
    expect(res.status).toBe(200);
    expect(callsWith('meetup:route-defaults')).toHaveLength(1);
    expect(callsWith('/* series:update */').at(-1)?.[1].slice(9, 12)).toEqual([10, 400, 205]);
  });
});
