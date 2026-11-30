import {
  GENERAL_SIGNALS,
  ORGANIZER_SIGNALS,
  RANKING_ALL_SPORTS,
  RANKING_PODIUM_SIZE,
  RANKING_SPORT_SIGNALS,
  isRankingCategory,
  isRankingPeriod,
  isRankingSport,
  type MyRanking,
  type RankingCategory,
  type RankingRow,
  type RankingSignal,
  type RankingSport,
} from '@rutamigo/config';

/**
 * Web helpers of the monthly rankings (docs/features/FEATURE_RANKINGS.md, "Web"): the page's
 * query string, the API path, the podium split and the "my month" state.
 */

/** `period` = 'current' or "YYYY-MM". */
export interface RankingQuery {
  category: RankingCategory;
  sport: RankingSport;
  period: string;
}

export const RANKING_QUERY_DEFAULTS: RankingQuery = { category: 'general', sport: RANKING_ALL_SPORTS, period: 'current' };

/** Reads ?category=&sport=&period= (anything unknown falls back to the default). */
export function readRankingQuery(params: { get: (key: string) => string | null }): RankingQuery {
  const category = params.get('category');
  const sport = params.get('sport');
  const period = params.get('period');
  return {
    category: isRankingCategory(category) ? category : RANKING_QUERY_DEFAULTS.category,
    sport: isRankingSport(sport) ? sport : RANKING_QUERY_DEFAULTS.sport,
    period: isRankingPeriod(period) ? period : RANKING_QUERY_DEFAULTS.period,
  };
}

/** The page's query string ("" for the defaults); defaults are left out. */
export function rankingSearch(query: RankingQuery): string {
  const params = new URLSearchParams();
  if (query.category !== RANKING_QUERY_DEFAULTS.category) params.set('category', query.category);
  if (query.sport !== RANKING_QUERY_DEFAULTS.sport) params.set('sport', query.sport);
  if (query.period !== RANKING_QUERY_DEFAULTS.period) params.set('period', query.period);
  return params.toString();
}

/** `/[locale]/private/rankings` with the query, for links and router.replace. */
export function rankingsHref(locale: string, query: Partial<RankingQuery> = {}): string {
  const search = rankingSearch({ ...RANKING_QUERY_DEFAULTS, ...query });
  return `/${locale}/private/rankings${search ? `?${search}` : ''}`;
}

/** GET /api/private/rankings with every parameter explicit. */
export function rankingListPath(query: RankingQuery, limit?: number): `/api/private/${string}` {
  const params = new URLSearchParams({ period: query.period, category: query.category, sport: query.sport });
  if (limit !== undefined) params.set('limit', String(limit));
  return `/api/private/rankings?${params.toString()}`;
}

/** GET /api/private/rankings/badges (mine without `userId`). */
export function rankingBadgesPath(userId?: string): `/api/private/${string}` {
  return userId
    ? `/api/private/rankings/badges?userId=${encodeURIComponent(userId)}`
    : '/api/private/rankings/badges';
}

/**
 * Podium = the rows with a podium rank (1–3, ties included, at most three cards); the rest go
 * in the list. Ranks are kept as given: with a blocked person removed the list may read 1, 3, 4.
 */
export function splitPodium(items: readonly RankingRow[]): { podium: RankingRow[]; rest: RankingRow[] } {
  const podium = items.filter((row) => row.rank <= RANKING_PODIUM_SIZE).slice(0, RANKING_PODIUM_SIZE);
  const rest = items.filter((row) => !podium.includes(row));
  return { podium, rest };
}

/** The signals of a category, in display order. */
export const rankingSignals = (category: RankingCategory): readonly RankingSignal[] =>
  category === 'general' ? GENERAL_SIGNALS : ORGANIZER_SIGNALS;

/** False for friendships, groups and active days in a per-sport ranking (they only count in All). */
export const signalCountsIn = (signal: RankingSignal, sport: RankingSport): boolean =>
  sport === RANKING_ALL_SPORTS || RANKING_SPORT_SIGNALS.includes(signal);

export type MyRankingState = 'excluded' | 'ranked' | 'notEligible' | 'noPoints';

/**
 * excluded (from webadmin) › ranked › notEligible (missing meetups or active days; also when the
 * backend sent no breakdown at all) › noPoints (eligible, but nothing scored yet).
 */
export function myRankingState(me: MyRanking): MyRankingState {
  if (me.excluded) return 'excluded';
  if (me.rank !== null) return 'ranked';
  if (me.breakdown?.eligible && me.score <= 0) return 'noPoints';
  return 'notEligible';
}

/** "YYYY-MM" as a Date in the middle of the month (UTC), for month-name formatting. */
export function periodDate(period: string): Date {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, 15, 12));
}
