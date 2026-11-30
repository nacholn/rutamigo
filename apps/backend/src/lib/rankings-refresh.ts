import {
  RANKING_CATEGORIES,
  RANKING_FINALIZE_DAY,
  RANKING_TIMEZONE,
  localDateInZone,
  rankingPeriodBounds,
  rankingPeriodOf,
  shiftRankingPeriod,
  type RankingCategory,
  type RankingRefreshPeriodResult,
  type RankingRefreshResult,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { getRankingConfig } from './rankings-config';
import { RANKING_STATS_SQL, buildRankingEntries, rowsToMonthStats, type RankedEntry } from './rankings-score';

/**
 * Stores the monthly rankings (worker job `rankings-refresh`, hourly, and webadmin on demand).
 *
 * - The current month is recomputed on every run; the previous one too until
 *   RANKING_FINALIZE_DAY (3rd, Europe/Madrid) of the current month. The first run from that day
 *   recomputes it one last time and marks it final; finalized months are never touched again.
 * - Upsert, not delete-all: unchanged rows are not rewritten (their updated_at stays) and only
 *   rows that no longer have any signal are removed.
 * - One transaction per (period, category). Its ranking_periods row is locked (FOR UPDATE), so
 *   two runs (two workers, or the worker and webadmin) serialize and the loser sees `is_final`.
 */

export interface RefreshPlanItem {
  period: string;
  finalize: boolean;
}

/** Which months a run touches. `period` forces one month (it must not be in the future). */
export function planRankingRefresh(now: Date, period?: string): RefreshPlanItem[] {
  const current = rankingPeriodOf(now);
  const previous = shiftRankingPeriod(current, -1);
  const day = Number(localDateInZone(now, RANKING_TIMEZONE).slice(8, 10));
  const previousCloses = day >= RANKING_FINALIZE_DAY;
  if (period !== undefined) {
    if (period > current) throw new RangeError(`Future ranking period: ${period}`);
    return [{ period, finalize: period < previous || (period === previous && previousCloses) }];
  }
  return [
    { period: previous, finalize: previousCloses },
    { period: current, finalize: false },
  ];
}

const UPSERT_SQL = `INSERT INTO monthly_rankings (period, category, sport, user_id, score, rank, breakdown, is_final)
  SELECT $1, $2, u.sport, u.user_id, u.score, u.rank, u.breakdown::jsonb, $3
  FROM unnest($4::text[], $5::uuid[], $6::numeric[], $7::int[], $8::text[])
    AS u(sport, user_id, score, rank, breakdown)
  ON CONFLICT (period, category, sport, user_id) DO UPDATE
  SET score = EXCLUDED.score, rank = EXCLUDED.rank, breakdown = EXCLUDED.breakdown, is_final = EXCLUDED.is_final
  WHERE (monthly_rankings.score, monthly_rankings.rank, monthly_rankings.breakdown, monthly_rankings.is_final)
    IS DISTINCT FROM (EXCLUDED.score, EXCLUDED.rank, EXCLUDED.breakdown, EXCLUDED.is_final)`;

const DELETE_STALE_SQL = `DELETE FROM monthly_rankings mr
  WHERE mr.period = $1 AND mr.category = $2
    AND NOT EXISTS (
      SELECT 1 FROM unnest($3::text[], $4::uuid[]) AS k(sport, user_id)
      WHERE k.sport = mr.sport AND k.user_id = mr.user_id
    )`;

/** Writes one (period, category) in its own transaction; never touches a finalized one. */
export async function writeCategory(
  client: Queryable,
  period: string,
  category: RankingCategory,
  entries: RankedEntry[],
  finalize: boolean,
  now: Date
): Promise<RankingRefreshPeriodResult> {
  await client.query(
    'INSERT INTO ranking_periods (period, category) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [period, category]
  );
  const locked = await client.query<{ is_final: boolean }>(
    'SELECT is_final FROM ranking_periods WHERE period = $1 AND category = $2 FOR UPDATE',
    [period, category]
  );
  if (locked.rows[0]?.is_final) return { period, category, status: 'final', rows: 0, ranked: 0, removed: 0 };

  const sports = entries.map((e) => e.sport);
  const users = entries.map((e) => e.userId);
  if (entries.length > 0) {
    await client.query(UPSERT_SQL, [
      period,
      category,
      finalize,
      sports,
      users,
      entries.map((e) => e.score),
      entries.map((e) => e.rank),
      entries.map((e) => JSON.stringify(e.breakdown)),
    ]);
  }
  const removed = await client.query(DELETE_STALE_SQL, [period, category, sports, users]);
  await client.query(
    `UPDATE ranking_periods
     SET refreshed_at = $3, is_final = $4, finalized_at = CASE WHEN $4 THEN $3::timestamptz END
     WHERE period = $1 AND category = $2`,
    [period, category, now, finalize]
  );
  return {
    period,
    category,
    status: finalize ? 'finalized' : 'refreshed',
    rows: entries.length,
    ranked: entries.filter((e) => e.rank !== null).length,
    removed: removed.rowCount ?? 0,
  };
}

/**
 * Recomputes the open months (see the file comment) or only `options.period`. `signal` is
 * checked between transactions (the worker's timeout).
 */
export async function refreshRankings(
  now: Date = new Date(),
  options: { period?: string; signal?: AbortSignal } = {}
): Promise<RankingRefreshResult> {
  const results: RankingRefreshPeriodResult[] = [];
  const config = await getRankingConfig();

  for (const { period, finalize } of planRankingRefresh(now, options.period)) {
    const final = await query<{ category: RankingCategory }>(
      'SELECT category FROM ranking_periods WHERE period = $1 AND is_final',
      [period]
    );
    const finalCategories = new Set(final.rows.map((r) => r.category));
    const open = RANKING_CATEGORIES.filter((c) => !finalCategories.has(c));
    for (const category of RANKING_CATEGORIES) {
      if (finalCategories.has(category)) results.push({ period, category, status: 'final', rows: 0, ranked: 0, removed: 0 });
    }
    if (open.length === 0) continue;

    const { startDate, endDate } = rankingPeriodBounds(period);
    const stats = await query(RANKING_STATS_SQL, [startDate, endDate, now]);
    const entries = buildRankingEntries(rowsToMonthStats(stats.rows), config);

    for (const category of open) {
      if (options.signal?.aborted) throw new Error('rankings refresh aborted');
      results.push(
        await withTransaction((client) => writeCategory(client, period, category, entries[category], finalize, now))
      );
    }
  }
  return { results };
}
