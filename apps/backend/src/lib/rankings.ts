import {
  RANKING_ALL_SPORTS,
  RANKING_DEFAULT_CONFIG,
  RANKING_DEFAULT_LIMIT,
  RANKING_MAX_LIMIT,
  RANKING_PODIUM_SIZE,
  isRankingCategory,
  isRankingPeriod,
  isRankingSport,
  rankingPeriodOf,
  type AdminRankingList,
  type AdminRankingRow,
  type MyRanking,
  type RankingBadge,
  type RankingBreakdown,
  type RankingCategory,
  type RankingEligibility,
  type RankingList,
  type RankingPeriod,
  type RankingSport,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { getRankingConfig } from './rankings-config';
import { USER_SUMMARY_COLUMNS, USER_SUMMARY_JOIN, iso, toUserSummary, type UserSummaryRow } from './users';

/**
 * Reading the stored monthly rankings (Block 11). Nothing is ranked on the fly: positions come
 * from monthly_rankings as the last refresh left them (rankings-refresh.ts).
 *
 * Visibility for users: blocked people (either way) and inactive accounts are left out of the
 * viewer's list, but everybody keeps the rank that was computed (so a list can go 1, 2, 4).
 * In open months users excluded from webadmin are hidden at once (the next refresh re-ranks);
 * finalized months stay as awarded.
 */

export interface RankingQuery {
  period: string;
  category: RankingCategory;
  sport: RankingSport;
  limit: number;
}

export type RankingQueryResult = { ok: true; value: RankingQuery } | { ok: false; field: string };

/** `period` (YYYY-MM or `current`, not in the future), `category`, `sport`, `limit`. */
export function parseRankingQuery(
  searchParams: URLSearchParams,
  now: Date,
  { defaultLimit = RANKING_DEFAULT_LIMIT, maxLimit = RANKING_MAX_LIMIT } = {}
): RankingQueryResult {
  const current = rankingPeriodOf(now);
  const rawPeriod = searchParams.get('period') || 'current';
  const period = rawPeriod === 'current' ? current : rawPeriod;
  if (!isRankingPeriod(period) || period > current) return { ok: false, field: 'period' };
  const category = searchParams.get('category') || 'general';
  if (!isRankingCategory(category)) return { ok: false, field: 'category' };
  const sport = searchParams.get('sport') || RANKING_ALL_SPORTS;
  if (!isRankingSport(sport)) return { ok: false, field: 'sport' };
  const rawLimit = parseInt(searchParams.get('limit') ?? '', 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  return { ok: true, value: { period, category, sport, limit } };
}

const toNumber = (value: unknown): number => Number(value ?? 0);

const toBreakdown = (value: unknown): RankingBreakdown => {
  const v = (value ?? {}) as Partial<RankingBreakdown>;
  return { counts: v.counts ?? {}, points: v.points ?? {}, eligible: v.eligible === true };
};

interface PeriodMeta {
  isFinal: boolean;
  refreshedAt: string | null;
}

async function getPeriodMeta(period: string, category: RankingCategory, db: Queryable): Promise<PeriodMeta> {
  const result = await db.query<{ is_final: boolean; refreshed_at: Date | null }>(
    'SELECT is_final, refreshed_at FROM ranking_periods WHERE period = $1 AND category = $2',
    [period, category]
  );
  const row = result.rows[0];
  return { isFinal: row?.is_final === true, refreshedAt: iso(row?.refreshed_at ?? null) };
}

export interface MyRankingRow {
  exclude_from_ranking: boolean;
  rank: number | null;
  score: string | number | null;
  breakdown: unknown;
  is_final: boolean | null;
  next_score: string | number | null;
  podium_score: string | number | null;
}

/**
 * `me` from the viewer's row and the scores around it, computed on the whole ranking (not on the
 * block-filtered list). toNext: tying the closest better score gives its position. podiumGap:
 * tying the lowest podium score is enough (ties share the position).
 */
export function toMyRanking(row: MyRankingRow | undefined): MyRanking {
  const excluded = row?.exclude_from_ranking === true;
  const hasRow = row !== undefined && row.score !== null;
  const hiddenByExclusion = excluded && row?.is_final !== true;
  const rank = hasRow && !hiddenByExclusion ? row.rank : null;
  const score = hasRow ? toNumber(row.score) : 0;
  const next = row?.next_score ?? null;
  const podium = row?.podium_score ?? null;
  return {
    rank,
    score,
    breakdown: hasRow ? toBreakdown(row.breakdown) : null,
    toNext: rank !== null && rank > 1 && next !== null ? toNumber(next) - score : null,
    podiumGap:
      rank === null ? null : rank <= RANKING_PODIUM_SIZE ? 0 : podium !== null ? toNumber(podium) - score : null,
    excluded,
  };
}

const MY_RANKING_SQL = `SELECT p.exclude_from_ranking, mr.rank, mr.score, mr.breakdown, mr.is_final,
    (SELECT MIN(o.score) FROM monthly_rankings o
     WHERE o.period = $2 AND o.category = $3 AND o.sport = $4 AND o.rank IS NOT NULL
       AND o.score > mr.score) AS next_score,
    (SELECT MIN(o.score) FROM monthly_rankings o
     WHERE o.period = $2 AND o.category = $3 AND o.sport = $4 AND o.rank <= ${RANKING_PODIUM_SIZE}) AS podium_score
  FROM profiles p
  LEFT JOIN monthly_rankings mr
    ON mr.user_id = p.user_id AND mr.period = $2 AND mr.category = $3 AND mr.sport = $4
  WHERE p.user_id = $1`;

export async function getMyRanking(
  userId: string,
  q: Omit<RankingQuery, 'limit'>,
  db: Queryable = { query }
): Promise<MyRanking> {
  const result = await db.query<MyRankingRow>(MY_RANKING_SQL, [userId, q.period, q.category, q.sport]);
  return toMyRanking(result.rows[0]);
}

type TopRow = UserSummaryRow & { rank: number; score: string | number };

/**
 * The minimums to rank from the live ranking_config (merged over the defaults). A failing read
 * falls back to the defaults: it only feeds the "how to get ranked" hint, never the list itself.
 */
export async function getRankingEligibility(db: Queryable = { query }): Promise<RankingEligibility> {
  try {
    const { minMeetups, minActiveDays } = (await getRankingConfig(db)).eligibility;
    return { minMeetups, minActiveDays };
  } catch (error) {
    console.error('[Rankings] eligibility config error:', error);
    return { ...RANKING_DEFAULT_CONFIG.eligibility };
  }
}

/** GET /api/private/rankings: the top `limit` visible to `viewer`, plus `me` and the current minimums. */
export async function listRankings(viewer: string, q: RankingQuery, db: Queryable = { query }): Promise<RankingList> {
  const [top, me, meta, eligibility] = await Promise.all([
    db.query<TopRow>(
      `SELECT mr.rank, mr.score, ${USER_SUMMARY_COLUMNS}
       FROM monthly_rankings mr
       JOIN profiles p ON p.user_id = mr.user_id
       ${USER_SUMMARY_JOIN}
       WHERE mr.period = $2 AND mr.category = $3 AND mr.sport = $4 AND mr.rank IS NOT NULL
         AND p.is_active AND (mr.is_final OR NOT p.exclude_from_ranking)
         AND (p.user_id = $1::uuid OR ${blockedEitherWaySql('$1', 'p.user_id')})
       ORDER BY mr.rank, p.name, p.user_id
       LIMIT $5`,
      [viewer, q.period, q.category, q.sport, q.limit]
    ),
    getMyRanking(viewer, q, db),
    getPeriodMeta(q.period, q.category, db),
    getRankingEligibility(db),
  ]);
  return {
    period: q.period,
    category: q.category,
    sport: q.sport,
    ...meta,
    items: top.rows.map((row) => ({ rank: row.rank, score: toNumber(row.score), user: toUserSummary(row) })),
    me,
    eligibility,
  };
}

/** Months with rankings, newest first (a month is final once both categories are). */
export async function listRankingPeriods(db: Queryable = { query }): Promise<RankingPeriod[]> {
  const result = await db.query<{
    period: string;
    is_final: boolean;
    refreshed_at: Date | null;
    finalized_at: Date | null;
  }>(
    `SELECT period, bool_and(is_final) AS is_final, MAX(refreshed_at) AS refreshed_at,
            MAX(finalized_at) AS finalized_at
     FROM ranking_periods GROUP BY period ORDER BY period DESC LIMIT 36`
  );
  return result.rows.map((r) => ({
    period: String(r.period).trim(),
    isFinal: r.is_final === true,
    refreshedAt: iso(r.refreshed_at),
    finalizedAt: r.is_final ? iso(r.finalized_at) : null,
  }));
}

/**
 * Podium positions (rank ≤ 3) of finalized months, newest first. Users excluded from webadmin
 * show none. Callers check that `userId` is visible to the viewer.
 */
export async function listRankingBadges(userId: string, db: Queryable = { query }): Promise<RankingBadge[]> {
  const result = await db.query<{ period: string; category: RankingCategory; sport: RankingSport; rank: number }>(
    `SELECT mr.period, mr.category, mr.sport, mr.rank
     FROM monthly_rankings mr
     JOIN profiles p ON p.user_id = mr.user_id
     WHERE mr.user_id = $1 AND mr.is_final AND mr.rank <= ${RANKING_PODIUM_SIZE}
       AND NOT p.exclude_from_ranking
     ORDER BY mr.period DESC, mr.rank, mr.category, mr.sport
     LIMIT 100`,
    [userId]
  );
  return result.rows.map((r) => ({
    period: String(r.period).trim(),
    category: r.category,
    sport: r.sport,
    rank: r.rank,
  }));
}

// ── Webadmin ────────────────────────────────────────────────────────────────────

interface AdminRow {
  rank: number | null;
  score: string | number;
  breakdown: unknown;
  updated_at: Date;
  user_id: string;
  name: string;
  email: string;
  is_active: boolean;
  exclude_from_ranking: boolean;
  total: string | number;
}

/** Every stored row of a (period, category, sport): ranked first, then the rest by score. */
export async function listAdminRankings(
  q: RankingQuery & { offset: number },
  db: Queryable = { query }
): Promise<AdminRankingList> {
  const [rows, meta] = await Promise.all([
    db.query<AdminRow>(
      `SELECT mr.rank, mr.score, mr.breakdown, mr.updated_at, p.user_id, p.name, p.email,
              p.is_active, p.exclude_from_ranking, COUNT(*) OVER () AS total
       FROM monthly_rankings mr
       JOIN profiles p ON p.user_id = mr.user_id
       WHERE mr.period = $1 AND mr.category = $2 AND mr.sport = $3
       ORDER BY mr.rank ASC NULLS LAST, mr.score DESC, p.name, p.user_id
       LIMIT $4 OFFSET $5`,
      [q.period, q.category, q.sport, q.limit, q.offset]
    ),
    getPeriodMeta(q.period, q.category, db),
  ]);
  const items: AdminRankingRow[] = rows.rows.map((r) => ({
    rank: r.rank,
    score: toNumber(r.score),
    userId: r.user_id,
    name: r.name,
    email: r.email,
    isActive: r.is_active,
    excluded: r.exclude_from_ranking,
    breakdown: toBreakdown(r.breakdown),
    updatedAt: iso(r.updated_at) as string,
  }));
  return {
    period: q.period,
    category: q.category,
    sport: q.sport,
    ...meta,
    items,
    total: rows.rows[0] ? toNumber(rows.rows[0].total) : 0,
    limit: q.limit,
    offset: q.offset,
  };
}

export async function getRankingExclusion(userId: string, db: Queryable = { query }): Promise<boolean | null> {
  const result = await db.query<{ exclude_from_ranking: boolean }>(
    'SELECT exclude_from_ranking FROM profiles WHERE user_id = $1',
    [userId]
  );
  return result.rows[0] ? result.rows[0].exclude_from_ranking : null;
}

/** Sets profiles.exclude_from_ranking; false when the user does not exist. */
export async function setRankingExclusion(userId: string, exclude: boolean, db: Queryable = { query }): Promise<boolean> {
  const result = await db.query('UPDATE profiles SET exclude_from_ranking = $2 WHERE user_id = $1', [userId, exclude]);
  return (result.rowCount ?? 0) > 0;
}

/** Whether `userId` exists, is active and neither of the two blocked the other. */
export async function isRankingUserVisible(viewer: string, userId: string, db: Queryable = { query }): Promise<boolean> {
  if (viewer === userId) return true;
  const result = await db.query(
    `SELECT 1 FROM profiles p WHERE p.user_id = $2 AND p.is_active AND ${blockedEitherWaySql('$1', 'p.user_id')}`,
    [viewer, userId]
  );
  return (result.rowCount ?? result.rows.length) > 0;
}
