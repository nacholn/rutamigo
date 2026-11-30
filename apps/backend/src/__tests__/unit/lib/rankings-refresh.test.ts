import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { planRankingRefresh, refreshRankings } from '@/lib/rankings-refresh';
import { parseRankingQuery, toMyRanking, type MyRankingRow } from '@/lib/rankings';
import { fakeDb, type FakeResult } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const mockedQuery = vi.mocked(query);
const mockedTx = vi.mocked(withTransaction);

describe('planRankingRefresh', () => {
  it('keeps the previous month open until the 3rd (Madrid) and closes it from then on', () => {
    expect(planRankingRefresh(new Date('2026-12-02T12:00:00Z'))).toEqual([
      { period: '2026-11', finalize: false },
      { period: '2026-12', finalize: false },
    ]);
    // 23:30 UTC on the 2nd is already the 3rd in Madrid.
    expect(planRankingRefresh(new Date('2026-12-02T23:30:00Z'))).toEqual([
      { period: '2026-11', finalize: true },
      { period: '2026-12', finalize: false },
    ]);
    expect(planRankingRefresh(new Date('2027-01-15T12:00:00Z'))).toEqual([
      { period: '2026-12', finalize: true },
      { period: '2027-01', finalize: false },
    ]);
  });

  it('forces one month: older months close, the current one never does, the future is refused', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    expect(planRankingRefresh(now, '2026-09')).toEqual([{ period: '2026-09', finalize: true }]);
    expect(planRankingRefresh(now, '2026-11')).toEqual([{ period: '2026-11', finalize: false }]);
    expect(planRankingRefresh(now, '2026-12')).toEqual([{ period: '2026-12', finalize: false }]);
    expect(() => planRankingRefresh(now, '2027-01')).toThrow(RangeError);
  });
});

describe('refreshRankings', () => {
  const U1 = '11111111-1111-4111-8111-111111111111';
  let finalPeriods: Set<string>;
  let txCalls: [string, unknown[]][];
  let txFinal: boolean;

  const statsRows = [
    { user_id: U1, sport: null, exclude_from_ranking: false, is_active: true, active_day: 2 },
    { user_id: U1, sport: 'trail', meetup_attended: 1 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    finalPeriods = new Set();
    txCalls = [];
    txFinal = false;
    mockedQuery.mockImplementation(
      fakeDb((sql, params): FakeResult | undefined => {
        if (sql.includes('FROM ranking_config')) return { rows: [] };
        if (sql.includes('FROM ranking_periods WHERE period = $1 AND is_final')) {
          return {
            rows: finalPeriods.has(params[0] as string)
              ? [{ category: 'general' }, { category: 'organizers' }]
              : [],
          };
        }
        if (sql.includes('WITH bounds AS')) return { rows: statsRows };
        return undefined;
      })
    );
    const client = {
      query: vi.fn(
        fakeDb((sql, params) => {
          txCalls.push([sql, params]);
          if (sql.includes('FOR UPDATE')) return { rows: [{ is_final: txFinal }] };
          if (sql.startsWith('DELETE FROM monthly_rankings')) return { rowCount: 2 };
          return undefined;
        })
      ),
    };
    mockedTx.mockImplementation(async (fn) => fn(client));
  });

  it('recomputes the open months in one transaction per (period, category) with an upsert', async () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const { results } = await refreshRankings(now);
    expect(results.map((r) => [r.period, r.category, r.status])).toEqual([
      ['2026-11', 'general', 'finalized'],
      ['2026-11', 'organizers', 'finalized'],
      ['2026-12', 'general', 'refreshed'],
      ['2026-12', 'organizers', 'refreshed'],
    ]);
    expect(mockedTx).toHaveBeenCalledTimes(4);

    const stats = mockedQuery.mock.calls.filter(([sql]) => String(sql).includes('WITH bounds AS'));
    expect(stats.map(([, params]) => params)).toEqual([
      ['2026-11-01', '2026-12-01', now],
      ['2026-12-01', '2027-01-01', now],
    ]);

    const upserts = txCalls.filter(([sql]) => sql.startsWith('INSERT INTO monthly_rankings'));
    expect(upserts[0][0]).toContain('ON CONFLICT (period, category, sport, user_id) DO UPDATE');
    expect(upserts[0][0]).toContain('IS DISTINCT FROM');
    const [period, category, finalize, sports, users, scores, ranks] = upserts[0][1];
    expect([period, category, finalize]).toEqual(['2026-11', 'general', true]);
    expect(sports).toEqual(['all', 'trail']);
    expect(users).toEqual([U1, U1]);
    expect(scores).toEqual([14, 10]);
    expect(ranks).toEqual([1, 1]);
    // Organizers has no rows: no upsert, but stale rows are still removed.
    expect(upserts).toHaveLength(2);
    expect(results[1]).toMatchObject({ rows: 0, removed: 2 });

    expect(txCalls.some(([sql]) => sql === 'DELETE FROM monthly_rankings WHERE period = $1')).toBe(false);
  });

  it('never touches finalized months (not even their stats)', async () => {
    finalPeriods.add('2026-11');
    const { results } = await refreshRankings(new Date('2026-12-10T12:00:00Z'));
    expect(results.filter((r) => r.period === '2026-11').map((r) => r.status)).toEqual(['final', 'final']);
    const stats = mockedQuery.mock.calls.filter(([sql]) => String(sql).includes('WITH bounds AS'));
    expect(stats).toHaveLength(1);
    expect(mockedTx).toHaveBeenCalledTimes(2);
  });

  it('re-checks finality under the row lock (another run may just have closed it)', async () => {
    txFinal = true;
    const { results } = await refreshRankings(new Date('2026-12-10T12:00:00Z'), { period: '2026-12' });
    expect(results.map((r) => r.status)).toEqual(['final', 'final']);
    expect(txCalls.some(([sql]) => sql.startsWith('INSERT INTO monthly_rankings'))).toBe(false);
  });

  it('applies the stored weights', async () => {
    mockedQuery.mockImplementation(
      fakeDb((sql) => {
        if (sql.includes('FROM ranking_config')) {
          return { rows: [{ key: 'general', value: { meetupAttended: { weight: 50, cap: 1 } }, updated_at: null }] };
        }
        if (sql.includes('WITH bounds AS')) return { rows: statsRows };
        return { rows: [] };
      })
    );
    await refreshRankings(new Date('2026-12-10T12:00:00Z'), { period: '2026-12' });
    const upsert = txCalls.find(([sql]) => sql.startsWith('INSERT INTO monthly_rankings'));
    expect(upsert?.[1][5]).toEqual([54, 50]);
  });

  it('stops between transactions when the signal aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(refreshRankings(new Date('2026-12-10T12:00:00Z'), { signal: controller.signal })).rejects.toThrow(
      'aborted'
    );
    expect(mockedTx).not.toHaveBeenCalled();
  });
});

describe('toMyRanking', () => {
  const row = (overrides: Partial<MyRankingRow>): MyRankingRow => ({
    exclude_from_ranking: false,
    rank: 5,
    score: '40',
    breakdown: { counts: { meetupAttended: 4 }, points: { meetupAttended: 40 }, eligible: true },
    is_final: false,
    next_score: '42',
    podium_score: '55',
    ...overrides,
  });

  it('gives the points to the next position and to the podium (tying is enough)', () => {
    expect(toMyRanking(row({}))).toEqual({
      rank: 5,
      score: 40,
      breakdown: { counts: { meetupAttended: 4 }, points: { meetupAttended: 40 }, eligible: true },
      toNext: 2,
      podiumGap: 15,
      excluded: false,
    });
  });

  it('is 0 on the podium and null toNext when first', () => {
    expect(toMyRanking(row({ rank: 3 }))).toMatchObject({ toNext: 2, podiumGap: 0 });
    expect(toMyRanking(row({ rank: 1, next_score: null }))).toMatchObject({ toNext: null, podiumGap: 0 });
  });

  it('has no gaps when unranked or without a row', () => {
    expect(toMyRanking(row({ rank: null }))).toMatchObject({ rank: null, score: 40, toNext: null, podiumGap: null });
    expect(
      toMyRanking(row({ rank: null, score: null, breakdown: null, is_final: null, next_score: null, podium_score: null }))
    ).toEqual({ rank: null, score: 0, breakdown: null, toNext: null, podiumGap: null, excluded: false });
    expect(toMyRanking(undefined)).toMatchObject({ rank: null, excluded: false });
  });

  it('hides an excluded user in open months but keeps finalized positions', () => {
    expect(toMyRanking(row({ exclude_from_ranking: true }))).toMatchObject({ rank: null, excluded: true, podiumGap: null });
    expect(toMyRanking(row({ exclude_from_ranking: true, is_final: true }))).toMatchObject({ rank: 5, excluded: true });
  });
});

describe('parseRankingQuery', () => {
  const now = new Date('2026-11-28T10:00:00Z');
  const parse = (qs: string) => parseRankingQuery(new URLSearchParams(qs), now);

  it('defaults to the current month, general, all sports and 20', () => {
    expect(parse('')).toEqual({ ok: true, value: { period: '2026-11', category: 'general', sport: 'all', limit: 20 } });
    expect(parse('period=current&category=organizers&sport=trail&limit=500')).toEqual({
      ok: true,
      value: { period: '2026-11', category: 'organizers', sport: 'trail', limit: 100 },
    });
    expect(parse('limit=abc').ok && parse('limit=abc')).toMatchObject({ value: { limit: 20 } });
  });

  it.each([
    ['period=2026-13', 'period'],
    ['period=2026-12', 'period'],
    ['period=nov', 'period'],
    ['category=best', 'category'],
    ['sport=swimming', 'sport'],
  ])('rejects %s', (qs, field) => {
    expect(parse(qs)).toEqual({ ok: false, field });
  });
});
