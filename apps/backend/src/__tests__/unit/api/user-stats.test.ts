import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { GET as STATS } from '@/app/api/private/users/[userId]/stats/route';
import { parseStatsWeeks, sumWeeks } from '@/lib/user-stats';
import { canSeeActivitySql } from '@/lib/privacy';
import { authHeaders, fakeDb, makeRequest, OTHER_USER_ID, routeParams, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);

interface State {
  access: { available: boolean; allowed: boolean } | null;
  weeks: unknown[];
  lifetime: unknown;
  sports: unknown[];
  fail: boolean;
}
let state: State;

const week = (weekStart: string, meetups: number, distance: string, elevation: number, duration: number) => ({
  week_start: weekStart,
  meetups: String(meetups),
  distance_km: distance,
  elevation_m: String(elevation),
  duration_min: String(duration),
});

const handler = (sql: string) => {
  if (state.fail && sql.includes('/* stats:')) throw new Error('relation "secret_table" does not exist');
  if (sql.includes('/* stats:access */')) return { rows: state.access ? [state.access] : [] };
  if (sql.includes('/* stats:weeks */')) return { rows: state.weeks };
  if (sql.includes('/* stats:lifetime */')) return { rows: [state.lifetime] };
  if (sql.includes('/* stats:sports */')) return { rows: state.sports };
  return undefined;
};

const statsCalls = () => mockedQuery.mock.calls.filter(([sql]) => String(sql).includes('/* stats:')) as [string, unknown[]][];
const call = (tag: string) => statsCalls().find(([sql]) => sql.includes(`/* stats:${tag} */`));

const get = (userId: string, qs = '', auth = true) =>
  STATS(
    makeRequest(`/api/private/users/${userId}/stats${qs}`, { headers: auth ? authHeaders : {} }),
    routeParams({ userId })
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  state = {
    access: { available: true, allowed: true },
    weeks: [
      week('2026-11-09', 0, '0.00', 0, 0),
      week('2026-11-16', 1, '0.10', 100, 60),
      week('2026-11-23', 0, '0.00', 0, 0),
      week('2026-11-30', 2, '0.20', 650, 150),
    ],
    lifetime: { meetups: '14', groups: '3', friends: '7', routes_created: '2' },
    sports: [
      { sport: 'trail', meetups: '10' },
      { sport: 'running', meetups: '4' },
    ],
    fail: false,
  };
  mockedQuery.mockImplementation(fakeDb(handler));
});

describe('GET /api/private/users/:userId/stats', () => {
  it('answers 401 without a token', async () => {
    const res = await get(OTHER_USER_ID, '', false);
    expect(res.status).toBe(401);
    expect(statsCalls()).toHaveLength(0);
  });

  it('returns the weekly series, totals, this week, lifetime and sports', async () => {
    const res = await get(OTHER_USER_ID);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.restricted).toBe(false);
    expect(data.sport).toBeNull();
    expect(data.weeks).toHaveLength(4);
    expect(data.weeks[1]).toEqual({ weekStart: '2026-11-16', meetups: 1, distanceKm: 0.1, elevationM: 100, durationMin: 60 });
    // 0.1 + 0.2 without float drift.
    expect(data.totals).toEqual({ meetups: 3, distanceKm: 0.3, elevationM: 750, durationMin: 210 });
    expect(data.thisWeek).toEqual({ meetups: 2, distanceKm: 0.2, elevationM: 650, durationMin: 150 });
    expect(data.lifetime).toEqual({ meetups: 14, groups: 3, friends: 7, routesCreated: 2 });
    expect(data.sportsPracticed).toEqual([
      { sport: 'trail', meetups: 10 },
      { sport: 'running', meetups: 4 },
    ]);
  });

  it('passes ids, sport and weeks as parameters (default 12 weeks, all sports)', async () => {
    await get(OTHER_USER_ID);
    expect(call('access')?.[1]).toEqual([USER_ID, OTHER_USER_ID]);
    const [weeksSql, weeksParams] = call('weeks')!;
    expect(weeksParams[0]).toBe(OTHER_USER_ID);
    expect(weeksParams[1]).toBeNull();
    expect(weeksParams[3]).toBe(12);
    expect(weeksSql).toContain('generate_series');
    expect(weeksSql).toContain("'Europe/Madrid'");
    expect(weeksSql).not.toContain(OTHER_USER_ID);
    expect(call('lifetime')?.[1]).toEqual([OTHER_USER_ID, null]);
  });

  it('counts only finished meetups with a seat, not marked no_show, with the route as fallback', async () => {
    await get(OTHER_USER_ID);
    const [sql] = call('weeks')!;
    expect(sql).toContain("mp.status = 'signed_up'");
    expect(sql).toContain("mp.attendance_status <> 'no_show'");
    expect(sql).toContain("m.status = 'finished'");
    expect(sql).toContain('COALESCE(m.distance_km, r.distance_km)');
    expect(sql).toContain('COALESCE(m.elevation_gain_m, r.elevation_gain_m)');
    expect(sql).toContain('COALESCE(m.estimated_minutes, rs.estimated_minutes)');
  });

  it('filters by sport and window size', async () => {
    const res = await get(OTHER_USER_ID, '?sport=trail&weeks=52');
    expect(res.status).toBe(200);
    expect((await res.json()).data.sport).toBe('trail');
    expect(call('weeks')?.[1][1]).toBe('trail');
    expect(call('weeks')?.[1][3]).toBe(52);
    expect(call('lifetime')?.[1]).toEqual([OTHER_USER_ID, 'trail']);
    // sportsPracticed is never sport-filtered.
    expect(call('sports')?.[1]).toEqual([OTHER_USER_ID]);
  });

  it('keeps zero-filled weeks from the series', async () => {
    state.weeks = [week('2026-11-09', 0, '0.00', 0, 0), week('2026-11-16', 0, '0.00', 0, 0),
      week('2026-11-23', 0, '0.00', 0, 0), week('2026-11-30', 0, '0.00', 0, 0)];
    state.sports = [];
    const { data } = await (await get(OTHER_USER_ID, '?weeks=4')).json();
    expect(data.weeks.map((w: { meetups: number }) => w.meetups)).toEqual([0, 0, 0, 0]);
    expect(data.totals).toEqual({ meetups: 0, distanceKm: 0, elevationM: 0, durationMin: 0 });
    expect(data.thisWeek).toEqual({ meetups: 0, distanceKm: 0, elevationM: 0, durationMin: 0 });
    expect(data.sportsPracticed).toEqual([]);
  });

  it('answers restricted with nulls when the activity is not visible', async () => {
    state.access = { available: true, allowed: false };
    const res = await get(OTHER_USER_ID, '?sport=running');
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      restricted: true,
      sport: 'running',
      weeks: null,
      totals: null,
      thisWeek: null,
      lifetime: null,
      sportsPracticed: null,
    });
    expect(call('weeks')).toBeUndefined();
    expect(call('lifetime')).toBeUndefined();
  });

  it('decides visibility with the shared activity rule', async () => {
    await get(OTHER_USER_ID);
    const [sql] = call('access')!;
    expect(sql).toContain(canSeeActivitySql('$1', 'p'));
    expect(sql).toContain('p.deleted_at IS NULL');
    expect(sql).toContain('blocked_users');
  });

  it('answers 404 user_not_available for a missing, deleted or blocking owner', async () => {
    state.access = null;
    let res = await get(OTHER_USER_ID);
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'user_not_available' });
    state.access = { available: false, allowed: false };
    res = await get(OTHER_USER_ID);
    expect(res.status).toBe(404);
  });

  it('accepts `me` as my own id', async () => {
    const res = await get('me');
    expect(res.status).toBe(200);
    expect(call('access')?.[1]).toEqual([USER_ID, USER_ID]);
  });

  it.each([
    ['not-a-uuid', '', 'userId'],
    [OTHER_USER_ID, '?sport=swimming', 'sport'],
    [OTHER_USER_ID, '?weeks=3', 'weeks'],
    [OTHER_USER_ID, '?weeks=53', 'weeks'],
    [OTHER_USER_ID, '?weeks=abc', 'weeks'],
    [OTHER_USER_ID, '?weeks=12.5', 'weeks'],
    [OTHER_USER_ID, '?weeks=-4', 'weeks'],
  ])('answers 400 for %s%s (%s)', async (userId, qs, field) => {
    const res = await get(userId, qs);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field });
    expect(statsCalls()).toHaveLength(0);
  });

  it('answers 500 without leaking internals', async () => {
    state.fail = true;
    const res = await get(OTHER_USER_ID);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('secret_table');
  });
});

describe('stats helpers', () => {
  it('parseStatsWeeks applies the default and the bounds', () => {
    const bounds = { default: 12, min: 4, max: 52 };
    expect(parseStatsWeeks(null, bounds)).toBe(12);
    expect(parseStatsWeeks('', bounds)).toBe(12);
    expect(parseStatsWeeks('4', bounds)).toBe(4);
    expect(parseStatsWeeks('52', bounds)).toBe(52);
    expect(parseStatsWeeks('1000', bounds)).toBeNull();
    expect(parseStatsWeeks('1e1', bounds)).toBeNull();
  });

  it('sumWeeks adds distances in hundredths', () => {
    const w = (distanceKm: number) => ({ meetups: 1, distanceKm, elevationM: 1, durationMin: 1 });
    expect(sumWeeks([w(0.1), w(0.2), w(10.25)])).toEqual({ meetups: 3, distanceKm: 10.55, elevationM: 3, durationMin: 3 });
    expect(sumWeeks([])).toEqual({ meetups: 0, distanceKm: 0, elevationM: 0, durationMin: 0 });
  });
});
