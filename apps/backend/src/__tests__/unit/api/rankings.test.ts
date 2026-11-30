import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RANKING_DEFAULT_CONFIG, rankingPeriodOf } from '@rutamigo/config';
import { query, withTransaction } from '@/lib/db';
import { refreshRankings } from '@/lib/rankings-refresh';
import { GET as LIST } from '@/app/api/private/rankings/route';
import { GET as PERIODS } from '@/app/api/private/rankings/periods/route';
import { GET as BADGES } from '@/app/api/private/rankings/badges/route';
import { GET as ADMIN_LIST } from '@/app/api/webadmin/rankings/route';
import { GET as CONFIG_GET, PATCH as CONFIG_PATCH } from '@/app/api/webadmin/rankings/config/route';
import { POST as REFRESH } from '@/app/api/webadmin/rankings/refresh/route';
import { GET as EXCLUDE_GET, PATCH as EXCLUDE_PATCH } from '@/app/api/webadmin/users/[userId]/ranking/route';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  noParams,
  OTHER_USER_ID,
  routeParams,
  summaryRow,
  THIRD_USER_ID,
  USER_ID,
  type FakeResult,
} from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock('@/lib/rankings-refresh', () => ({ refreshRankings: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const CURRENT = rankingPeriodOf(new Date());

type Handler = (sql: string, params: unknown[]) => FakeResult | undefined;

/** Answers withAuth/withAdmin's own queries, then delegates to `handler`. */
function db(handler: Handler, { admin = false } = {}) {
  mockedQuery.mockImplementation(
    fakeDb((sql, params) => {
      if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [{ is_active: true }] };
      if (sql.startsWith('SELECT is_admin, is_active')) return { rows: [{ is_admin: admin, is_active: true }] };
      if (sql.startsWith('WITH touched AS')) return { rows: [] };
      return handler(sql, params);
    })
  );
}

const get = (url: string) => makeRequest(url, { headers: authHeaders });
const send = (url: string, method: string, body?: unknown) =>
  makeRequest(url, { method, body, headers: authHeaders });

const body = async (res: Response) => res.json();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
});

describe('auth tiers', () => {
  it('private endpoints need a token', async () => {
    for (const handler of [LIST, PERIODS, BADGES]) {
      const res = await handler(makeRequest('/api/private/rankings'), noParams);
      expect(res.status).toBe(401);
    }
  });

  it('webadmin endpoints reject a signed-in non-admin with 403', async () => {
    db(() => undefined, { admin: false });
    const calls = [
      ADMIN_LIST(get('/api/webadmin/rankings'), noParams),
      CONFIG_GET(get('/api/webadmin/rankings/config'), noParams),
      CONFIG_PATCH(send('/api/webadmin/rankings/config', 'PATCH', { general: { comment: { weight: 2 } } }), noParams),
      REFRESH(send('/api/webadmin/rankings/refresh', 'POST'), noParams),
      EXCLUDE_PATCH(send(`/api/webadmin/users/${OTHER_USER_ID}/ranking`, 'PATCH', { exclude: true }), routeParams({ userId: OTHER_USER_ID })),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
    expect(refreshRankings).not.toHaveBeenCalled();
  });
});

describe('GET /api/private/rankings', () => {
  const topRows = [
    { rank: 1, score: '50', ...summaryRow(OTHER_USER_ID, 'Ana') },
    { rank: 3, score: '30', ...summaryRow(USER_ID, 'Yo') },
  ];
  const meRow = {
    exclude_from_ranking: false,
    rank: 3,
    score: '30',
    breakdown: { counts: { meetupAttended: 3 }, points: { meetupAttended: 30 }, eligible: true },
    is_final: false,
    next_score: '40',
    podium_score: '30',
  };

  const handler: Handler = (sql) => {
    if (sql.includes('LIMIT $5')) return { rows: topRows };
    if (sql.includes('LEFT JOIN monthly_rankings mr')) return { rows: [meRow] };
    if (sql.includes('FROM ranking_periods WHERE period = $1 AND category = $2')) {
      return { rows: [{ is_final: false, refreshed_at: new Date('2026-11-28T10:07:00Z') }] };
    }
    return undefined;
  };

  it('returns the top with UserSummary, the period meta and me', async () => {
    db(handler);
    const res = await LIST(get('/api/private/rankings?category=general&sport=trail&limit=5'), noParams);
    expect(res.status).toBe(200);
    const { data } = await body(res);
    expect(data).toMatchObject({
      period: CURRENT,
      category: 'general',
      sport: 'trail',
      isFinal: false,
      refreshedAt: '2026-11-28T10:07:00.000Z',
    });
    expect(data.items).toEqual([
      { rank: 1, score: 50, user: expect.objectContaining({ userId: OTHER_USER_ID, name: 'Ana' }) },
      { rank: 3, score: 30, user: expect.objectContaining({ userId: USER_ID }) },
    ]);
    expect(data.me).toEqual({
      rank: 3,
      score: 30,
      breakdown: meRow.breakdown,
      toNext: 10,
      podiumGap: 0,
      excluded: false,
    });
  });

  it('filters blocked people either way with the viewer from the token, values as parameters', async () => {
    db(handler);
    await LIST(get(`/api/private/rankings?period=${CURRENT}&category=organizers&sport=running&limit=7`), noParams);
    const [sql, params] = mockedQuery.mock.calls.find(([s]) => String(s).includes('LIMIT $5'))!;
    expect(sql).toContain('blocked_users');
    expect(sql).toContain('bu.blocker_id = $1::uuid');
    expect(sql).toContain('mr.rank IS NOT NULL');
    expect(sql).toContain('(mr.is_final OR NOT p.exclude_from_ranking)');
    expect(params).toEqual([USER_ID, CURRENT, 'organizers', 'running', 7]);
  });

  it('caps limit at 100', async () => {
    db(handler);
    await LIST(get('/api/private/rankings?limit=1000'), noParams);
    const [, params] = mockedQuery.mock.calls.find(([s]) => String(s).includes('LIMIT $5'))!;
    expect(params?.[4]).toBe(100);
  });

  it.each([
    ['period=2026-13', 'period'],
    ['period=2999-01', 'period'],
    ['category=fastest', 'category'],
    ['sport=swimming', 'sport'],
  ])('400 for %s', async (qs, field) => {
    db(handler);
    const res = await LIST(get(`/api/private/rankings?${qs}`), noParams);
    expect(res.status).toBe(400);
    expect((await body(res)).details).toEqual({ field });
  });

  it('eligibility: the minimums of the live ranking_config, defaults when unset or unreadable', async () => {
    let configRows: unknown[] | Error = [
      { key: 'eligibility', value: { minMeetups: 3, minActiveDays: 2 }, updated_at: new Date('2026-11-28T09:00:00Z') },
    ];
    db((sql, params) => {
      if (sql.startsWith('SELECT key, value, updated_at FROM ranking_config')) {
        if (configRows instanceof Error) throw configRows;
        return { rows: configRows };
      }
      return handler(sql, params);
    });
    let { data } = await body(await LIST(get('/api/private/rankings'), noParams));
    expect(data.eligibility).toEqual({ minMeetups: 3, minActiveDays: 2 });

    configRows = [];
    ({ data } = await body(await LIST(get('/api/private/rankings'), noParams)));
    expect(data.eligibility).toEqual(RANKING_DEFAULT_CONFIG.eligibility);

    // A partial / invalid stored value falls back per field.
    configRows = [{ key: 'eligibility', value: { minMeetups: 0, minActiveDays: 5 }, updated_at: new Date() }];
    ({ data } = await body(await LIST(get('/api/private/rankings'), noParams)));
    expect(data.eligibility).toEqual({ minMeetups: RANKING_DEFAULT_CONFIG.eligibility.minMeetups, minActiveDays: 5 });

    // The hint never breaks the list.
    configRows = new Error('relation "ranking_config" does not exist');
    const res = await LIST(get('/api/private/rankings'), noParams);
    expect(res.status).toBe(200);
    const json = await body(res);
    expect(json.data.eligibility).toEqual(RANKING_DEFAULT_CONFIG.eligibility);
    expect(JSON.stringify(json)).not.toContain('ranking_config');
  });

  it('never leaks internals on a database error', async () => {
    db(() => {
      throw new Error('relation "monthly_rankings" does not exist');
    });
    const res = await LIST(get('/api/private/rankings'), noParams);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await body(res))).not.toContain('monthly_rankings');
  });
});

describe('GET /api/private/rankings/periods', () => {
  it('lists the periods with their final flag', async () => {
    db((sql) =>
      sql.includes('GROUP BY period')
        ? {
            rows: [
              { period: '2026-11', is_final: false, refreshed_at: new Date('2026-11-28T10:07:00Z'), finalized_at: null },
              { period: '2026-10', is_final: true, refreshed_at: new Date('2026-11-03T00:07:00Z'), finalized_at: new Date('2026-11-03T00:07:00Z') },
            ],
          }
        : undefined
    );
    const res = await PERIODS(get('/api/private/rankings/periods'), noParams);
    expect((await body(res)).data).toEqual([
      { period: '2026-11', isFinal: false, refreshedAt: '2026-11-28T10:07:00.000Z', finalizedAt: null },
      { period: '2026-10', isFinal: true, refreshedAt: '2026-11-03T00:07:00.000Z', finalizedAt: '2026-11-03T00:07:00.000Z' },
    ]);
  });
});

describe('GET /api/private/rankings/badges', () => {
  const badgeRows = [{ period: '2026-10', category: 'general', sport: 'all', rank: 2 }];

  it('returns my podium positions of finalized months by default', async () => {
    db((sql) => (sql.includes('mr.is_final AND mr.rank <= 3') ? { rows: badgeRows } : undefined));
    const res = await BADGES(get('/api/private/rankings/badges'), noParams);
    expect(res.status).toBe(200);
    expect((await body(res)).data).toEqual(badgeRows);
    const [, params] = mockedQuery.mock.calls.find(([s]) => String(s).includes('mr.is_final'))!;
    expect(params).toEqual([USER_ID]);
  });

  it("returns another visible user's badges", async () => {
    db((sql) => {
      if (sql.includes('p.is_active AND NOT EXISTS')) return { rows: [{ '?column?': 1 }] };
      if (sql.includes('mr.is_final AND mr.rank <= 3')) return { rows: badgeRows };
      return undefined;
    });
    const res = await BADGES(get(`/api/private/rankings/badges?userId=${OTHER_USER_ID}`), noParams);
    expect(res.status).toBe(200);
    const [, params] = mockedQuery.mock.calls.find(([s]) => String(s).includes('mr.is_final'))!;
    expect(params).toEqual([OTHER_USER_ID]);
  });

  it('404 user_not_available when blocked either way, inactive or missing', async () => {
    db(() => undefined);
    const res = await BADGES(get(`/api/private/rankings/badges?userId=${THIRD_USER_ID}`), noParams);
    expect(res.status).toBe(404);
    expect((await body(res)).details).toEqual({ reason: 'user_not_available' });
    const [sql, params] = mockedQuery.mock.calls.find(([s]) => String(s).includes('p.is_active AND'))!;
    expect(sql).toContain('blocked_users');
    expect(params).toEqual([USER_ID, THIRD_USER_ID]);
  });

  it('400 for an invalid userId', async () => {
    db(() => undefined);
    const res = await BADGES(get('/api/private/rankings/badges?userId=nope'), noParams);
    expect(res.status).toBe(400);
    expect((await body(res)).details).toEqual({ field: 'userId' });
  });
});

describe('GET /api/webadmin/rankings', () => {
  it('lists every row without block filtering, with flags and pagination', async () => {
    db(
      (sql) => {
        if (sql.includes('COUNT(*) OVER ()')) {
          return {
            rows: [
              {
                rank: null,
                score: '12',
                breakdown: { counts: {}, points: {}, eligible: true },
                updated_at: new Date('2026-11-28T10:07:00Z'),
                user_id: OTHER_USER_ID,
                name: 'Ana',
                email: 'ana@example.com',
                is_active: true,
                exclude_from_ranking: true,
                total: '41',
              },
            ],
          };
        }
        return undefined;
      },
      { admin: true }
    );
    const res = await ADMIN_LIST(get('/api/webadmin/rankings?sport=trail&limit=500&offset=40'), noParams);
    expect(res.status).toBe(200);
    const { data } = await body(res);
    expect(data).toMatchObject({ sport: 'trail', total: 41, limit: 200, offset: 40, isFinal: false, refreshedAt: null });
    expect(data.items[0]).toMatchObject({ rank: null, score: 12, userId: OTHER_USER_ID, excluded: true, email: 'ana@example.com' });
    const [sql] = mockedQuery.mock.calls.find(([s]) => String(s).includes('COUNT(*) OVER ()'))!;
    expect(sql).not.toContain('blocked_users');
  });

  it('400 for an invalid category', async () => {
    db(() => undefined, { admin: true });
    const res = await ADMIN_LIST(get('/api/webadmin/rankings?category=x'), noParams);
    expect(res.status).toBe(400);
  });
});

describe('/api/webadmin/rankings/config', () => {
  it('GET returns the merged config and the defaults', async () => {
    db(
      (sql) =>
        sql.startsWith('SELECT key, value, updated_at FROM ranking_config')
          ? { rows: [{ key: 'general', value: { comment: { weight: 4, cap: 10 } }, updated_at: new Date('2026-11-28T09:00:00Z') }] }
          : undefined,
      { admin: true }
    );
    const res = await CONFIG_GET(get('/api/webadmin/rankings/config'), noParams);
    const { data } = await body(res);
    expect(data.config.general.comment).toEqual({ weight: 4, cap: 10 });
    expect(data.config.general.photo).toEqual(RANKING_DEFAULT_CONFIG.general.photo);
    expect(data.defaults).toEqual(RANKING_DEFAULT_CONFIG);
    expect(data.updatedAt).toBe('2026-11-28T09:00:00.000Z');
  });

  it('PATCH validates and stores the full key with the admin id', async () => {
    db(() => undefined, { admin: true });
    const tx: [string, unknown[]][] = [];
    const client = {
      query: vi.fn(
        fakeDb((sql, params) => {
          tx.push([sql, params]);
          return { rows: [] };
        })
      ),
    };
    vi.mocked(withTransaction).mockImplementation(async (fn) => fn(client));
    const res = await CONFIG_PATCH(
      send('/api/webadmin/rankings/config', 'PATCH', { general: { comment: { weight: 2, cap: null } } }),
      noParams
    );
    expect(res.status).toBe(200);
    const insert = tx.find(([sql]) => sql.startsWith('INSERT INTO ranking_config'))!;
    expect(insert[1][0]).toBe('general');
    expect(JSON.parse(insert[1][1] as string).comment).toEqual({ weight: 2, cap: null });
    expect(JSON.parse(insert[1][1] as string).photo).toEqual(RANKING_DEFAULT_CONFIG.general.photo);
    expect(insert[1][2]).toBe(USER_ID);
    expect(tx.filter(([sql]) => sql.startsWith('INSERT INTO ranking_config'))).toHaveLength(1);
  });

  it.each([
    [{ general: { noShow: { weight: 3 } } }, 'general.noShow.weight', 'out_of_range'],
    [{ organizers: { meetupHeld: { weight: 2.5 } } }, 'organizers.meetupHeld.weight', 'not_integer'],
    [{}, 'body', 'empty'],
    ['not json', 'body', 'invalid_body'],
  ])('PATCH 400 for %j', async (payload, field, code) => {
    db(() => undefined, { admin: true });
    const res = await CONFIG_PATCH(send('/api/webadmin/rankings/config', 'PATCH', payload), noParams);
    expect(res.status).toBe(400);
    expect((await body(res)).details).toEqual({ field, code });
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe('POST /api/webadmin/rankings/refresh', () => {
  const result = { results: [{ period: CURRENT, category: 'general', status: 'refreshed', rows: 3, ranked: 2, removed: 0 }] };

  it('refreshes the open months with an empty body', async () => {
    db(() => undefined, { admin: true });
    vi.mocked(refreshRankings).mockResolvedValue(result as never);
    const res = await REFRESH(send('/api/webadmin/rankings/refresh', 'POST'), noParams);
    expect(res.status).toBe(200);
    expect((await body(res)).data).toEqual(result);
    expect(refreshRankings).toHaveBeenCalledWith(expect.any(Date), { period: undefined });
  });

  it('refreshes one given month', async () => {
    db(() => undefined, { admin: true });
    vi.mocked(refreshRankings).mockResolvedValue(result as never);
    await REFRESH(send('/api/webadmin/rankings/refresh', 'POST', { period: '2026-09' }), noParams);
    expect(refreshRankings).toHaveBeenCalledWith(expect.any(Date), { period: '2026-09' });
  });

  it.each([[{ period: '2026-13' }], [{ period: '2999-01' }], [{ period: 202609 }]])('400 for %j', async (payload) => {
    db(() => undefined, { admin: true });
    const res = await REFRESH(send('/api/webadmin/rankings/refresh', 'POST', payload), noParams);
    expect(res.status).toBe(400);
    expect((await body(res)).details).toEqual({ field: 'period' });
    expect(refreshRankings).not.toHaveBeenCalled();
  });

  it('400 for a body that is not an object', async () => {
    db(() => undefined, { admin: true });
    const res = await REFRESH(send('/api/webadmin/rankings/refresh', 'POST', '[1]'), noParams);
    expect(res.status).toBe(400);
  });
});

describe('/api/webadmin/users/:userId/ranking', () => {
  const ctx = routeParams({ userId: OTHER_USER_ID });

  it('PATCH sets the exclusion', async () => {
    db((sql) => (sql.startsWith('UPDATE profiles SET exclude_from_ranking') ? { rowCount: 1 } : undefined), { admin: true });
    const res = await EXCLUDE_PATCH(send(`/api/webadmin/users/${OTHER_USER_ID}/ranking`, 'PATCH', { exclude: true }), ctx);
    expect(res.status).toBe(200);
    expect((await body(res)).data).toEqual({ userId: OTHER_USER_ID, exclude: true });
    const [, params] = mockedQuery.mock.calls.find(([s]) => String(s).startsWith('UPDATE profiles SET exclude'))!;
    expect(params).toEqual([OTHER_USER_ID, true]);
  });

  it('PATCH 400 / 404', async () => {
    db(() => ({ rowCount: 0 }), { admin: true });
    const bad = await EXCLUDE_PATCH(send('/api/webadmin/users/x/ranking', 'PATCH', { exclude: true }), routeParams({ userId: 'x' }));
    expect(bad.status).toBe(400);
    const noBool = await EXCLUDE_PATCH(send(`/api/webadmin/users/${OTHER_USER_ID}/ranking`, 'PATCH', { exclude: 'yes' }), ctx);
    expect(noBool.status).toBe(400);
    expect((await body(noBool)).details).toEqual({ field: 'exclude' });
    const missing = await EXCLUDE_PATCH(send(`/api/webadmin/users/${OTHER_USER_ID}/ranking`, 'PATCH', { exclude: false }), ctx);
    expect(missing.status).toBe(404);
  });

  it('GET returns the flag or 404', async () => {
    db((sql) => (sql.startsWith('SELECT exclude_from_ranking') ? { rows: [{ exclude_from_ranking: false }] } : undefined), { admin: true });
    const res = await EXCLUDE_GET(get(`/api/webadmin/users/${OTHER_USER_ID}/ranking`), ctx);
    expect((await body(res)).data).toEqual({ userId: OTHER_USER_ID, exclude: false });
    db(() => undefined, { admin: true });
    expect((await EXCLUDE_GET(get(`/api/webadmin/users/${OTHER_USER_ID}/ranking`), ctx)).status).toBe(404);
  });
});
