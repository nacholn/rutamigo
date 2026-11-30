import {
  GENERAL_SIGNALS,
  ORGANIZER_SIGNALS,
  RANKING_ALL_SPORTS,
  RANKING_CATEGORIES,
  RANKING_SPORT_SIGNALS,
  type RankingBreakdown,
  type RankingCategory,
  type RankingConfig,
  type RankingSignal,
  type RankingSignalConfig,
  type RankingSport,
} from '@rutamigo/config';

/**
 * Monthly ranking scores (Block 11, docs/features/FEATURE_RANKINGS.md).
 *
 * One aggregated statement (RANKING_STATS_SQL) counts every signal of a month per user and
 * sport; the pure functions below turn the counts into scores with the live config (weights,
 * caps, eligibility) and rank them. No per-user or per-group queries.
 *
 * Fixes over Bicicita's interaction-score.ts: cancelled meetups (and their RSVPs, comments and
 * photos) never count; no-shows and late cancellations penalise; only the month is counted
 * (no all-time totals); weights come from ranking_config; per-sport rankings; guests never
 * count (an organiser could add fake ones).
 */

const COUNT_COLUMNS: Record<RankingSignal, string> = {
  meetupAttended: 'meetup_attended',
  meetupJoined: 'meetup_joined',
  meetupSignup: 'meetup_signup',
  noShow: 'no_show',
  comment: 'comment',
  photo: 'photo',
  friendship: 'friendship',
  groupJoined: 'group_joined',
  activeDay: 'active_day',
  meetupHeld: 'meetup_held',
  participant: 'participant',
  seriesOccurrence: 'series_occurrence',
  lateCancellation: 'late_cancellation',
};

/**
 * Counts of one month. $1 = first local day of the month, $2 = first local day of the next
 * (both "YYYY-MM-DD", Europe/Madrid), $3 = now.
 *
 * - Meetups belong to the month of their start. A meetup is *held* when it is not cancelled and
 *   is finished or its start has passed. Only seats count (`meetup_participants.status =
 *   'signed_up'`, never the waitlist).
 * - Comments and photos count by their own date, only on non-cancelled meetups.
 * - Friendships (one row per direction = one per person), groups joined (active member of an
 *   active group) and active days (user_activity_days) have no sport.
 *
 * Rows: one per (user, sport) with the sport signals, and one per user with `sport IS NULL`
 * carrying the profile flags and the signals without sport.
 */
export const RANKING_STATS_SQL = `
WITH bounds AS (
  SELECT ($1::date::timestamp AT TIME ZONE 'Europe/Madrid') AS from_at,
         ($2::date::timestamp AT TIME ZONE 'Europe/Madrid') AS to_at,
         $3::timestamptz AS now_at
),
pm AS (
  SELECT m.id, m.sport, m.created_by, m.series_id, m.status, m.starts_at, m.cancelled_at, m.cancelled_by,
         (m.status <> 'cancelled' AND (m.status = 'finished' OR m.starts_at <= b.now_at)) AS held
  FROM meetups m CROSS JOIN bounds b
  WHERE m.starts_at >= b.from_at AND m.starts_at < b.to_at
),
seats AS (
  SELECT mp.meetup_id, mp.user_id, mp.attendance_status, pm.sport, pm.held,
         pm.status AS meetup_status, (mp.user_id = pm.created_by) AS own
  FROM meetup_participants mp
  JOIN pm ON pm.id = mp.meetup_id
  WHERE mp.status = 'signed_up'
),
participation AS (
  SELECT user_id, sport,
         COUNT(*) FILTER (WHERE held AND attendance_status IN ('present', 'completed')) AS meetup_attended,
         COUNT(*) FILTER (WHERE held AND attendance_status IN ('signed_up', 'did_not_finish')) AS meetup_joined,
         COUNT(*) FILTER (WHERE meetup_status <> 'cancelled' AND NOT own) AS meetup_signup,
         COUNT(*) FILTER (WHERE held AND attendance_status = 'no_show') AS no_show
  FROM seats
  GROUP BY user_id, sport
),
others AS (
  SELECT meetup_id,
         COUNT(*) FILTER (WHERE attendance_status <> 'no_show') AS came
  FROM seats
  WHERE NOT own
  GROUP BY meetup_id
),
organized AS (
  SELECT pm.created_by AS user_id, pm.sport,
         COUNT(*) FILTER (WHERE pm.held AND o.came > 0) AS meetup_held,
         COALESCE(SUM(o.came) FILTER (WHERE pm.held), 0) AS participant,
         COUNT(*) FILTER (WHERE pm.held AND o.came > 0 AND pm.series_id IS NOT NULL) AS series_occurrence,
         COUNT(*) FILTER (WHERE pm.status = 'cancelled' AND pm.cancelled_by = pm.created_by
                            AND pm.cancelled_at > pm.starts_at - INTERVAL '24 hours') AS late_cancellation
  FROM pm
  JOIN others o ON o.meetup_id = pm.id
  WHERE pm.created_by IS NOT NULL
  GROUP BY pm.created_by, pm.sport
),
comments AS (
  SELECT c.user_id, m.sport, COUNT(*) AS comment
  FROM meetup_comments c
  JOIN meetups m ON m.id = c.meetup_id
  CROSS JOIN bounds b
  WHERE m.status <> 'cancelled' AND c.created_at >= b.from_at AND c.created_at < b.to_at
  GROUP BY c.user_id, m.sport
),
photos AS (
  SELECT i.uploaded_by AS user_id, m.sport, COUNT(*) AS photo
  FROM meetup_images i
  JOIN meetups m ON m.id = i.meetup_id
  CROSS JOIN bounds b
  WHERE i.uploaded_by IS NOT NULL AND m.status <> 'cancelled'
    AND i.created_at >= b.from_at AND i.created_at < b.to_at
  GROUP BY i.uploaded_by, m.sport
),
sport_stats AS (
  SELECT user_id, sport,
         SUM(meetup_attended)::int AS meetup_attended, SUM(meetup_joined)::int AS meetup_joined,
         SUM(meetup_signup)::int AS meetup_signup, SUM(no_show)::int AS no_show,
         SUM(comment)::int AS comment, SUM(photo)::int AS photo,
         SUM(meetup_held)::int AS meetup_held, SUM(participant)::int AS participant,
         SUM(series_occurrence)::int AS series_occurrence, SUM(late_cancellation)::int AS late_cancellation
  FROM (
    SELECT user_id, sport, meetup_attended, meetup_joined, meetup_signup, no_show,
           0 AS comment, 0 AS photo, 0 AS meetup_held, 0 AS participant, 0 AS series_occurrence, 0 AS late_cancellation
    FROM participation
    UNION ALL SELECT user_id, sport, 0, 0, 0, 0, comment, 0, 0, 0, 0, 0 FROM comments
    UNION ALL SELECT user_id, sport, 0, 0, 0, 0, 0, photo, 0, 0, 0, 0 FROM photos
    UNION ALL SELECT user_id, sport, 0, 0, 0, 0, 0, 0, meetup_held, participant, series_occurrence, late_cancellation
    FROM organized
  ) s
  GROUP BY user_id, sport
),
friends AS (
  SELECT f.user_id, COUNT(*) AS friendship
  FROM friendships f CROSS JOIN bounds b
  WHERE f.created_at >= b.from_at AND f.created_at < b.to_at
  GROUP BY f.user_id
),
groups_joined AS (
  SELECT gm.user_id, COUNT(*) AS group_joined
  FROM group_members gm
  JOIN groups g ON g.id = gm.group_id AND g.is_active
  CROSS JOIN bounds b
  WHERE gm.status = 'active' AND gm.joined_at >= b.from_at AND gm.joined_at < b.to_at
  GROUP BY gm.user_id
),
active AS (
  SELECT user_id, COUNT(*) AS active_day
  FROM user_activity_days
  WHERE day >= $1::date AND day < $2::date
  GROUP BY user_id
),
users AS (
  SELECT user_id FROM sport_stats
  UNION SELECT user_id FROM friends
  UNION SELECT user_id FROM groups_joined
  UNION SELECT user_id FROM active
)
SELECT u.user_id, NULL::text AS sport, p.exclude_from_ranking, p.is_active,
       COALESCE(f.friendship, 0)::int AS friendship,
       COALESCE(gj.group_joined, 0)::int AS group_joined,
       COALESCE(a.active_day, 0)::int AS active_day,
       0 AS meetup_attended, 0 AS meetup_joined, 0 AS meetup_signup, 0 AS no_show, 0 AS comment,
       0 AS photo, 0 AS meetup_held, 0 AS participant, 0 AS series_occurrence, 0 AS late_cancellation
FROM users u
JOIN profiles p ON p.user_id = u.user_id
LEFT JOIN friends f ON f.user_id = u.user_id
LEFT JOIN groups_joined gj ON gj.user_id = u.user_id
LEFT JOIN active a ON a.user_id = u.user_id
UNION ALL
SELECT ss.user_id, ss.sport::text, NULL, NULL, 0, 0, 0,
       ss.meetup_attended, ss.meetup_joined, ss.meetup_signup, ss.no_show, ss.comment,
       ss.photo, ss.meetup_held, ss.participant, ss.series_occurrence, ss.late_cancellation
FROM sport_stats ss`;

export type SignalCounts = Record<RankingSignal, number>;

export interface UserMonthStats {
  userId: string;
  excluded: boolean;
  isActive: boolean;
  /** Signals without sport (friendship, groupJoined, activeDay); the rest are 0. */
  base: SignalCounts;
  /** Sport signals per sport. */
  sports: Map<string, SignalCounts>;
}

export const emptyCounts = (): SignalCounts =>
  Object.fromEntries(Object.keys(COUNT_COLUMNS).map((s) => [s, 0])) as SignalCounts;

const toInt = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

export type StatsRow = Record<string, unknown>;

/** Groups the rows of RANKING_STATS_SQL per user. */
export function rowsToMonthStats(rows: StatsRow[]): UserMonthStats[] {
  const byUser = new Map<string, UserMonthStats>();
  const get = (userId: string) => {
    let stats = byUser.get(userId);
    if (!stats) {
      stats = { userId, excluded: false, isActive: true, base: emptyCounts(), sports: new Map() };
      byUser.set(userId, stats);
    }
    return stats;
  };
  for (const row of rows) {
    const stats = get(String(row.user_id));
    const counts = emptyCounts();
    for (const [signal, column] of Object.entries(COUNT_COLUMNS)) counts[signal as RankingSignal] = toInt(row[column]);
    if (row.sport === null || row.sport === undefined) {
      stats.excluded = row.exclude_from_ranking === true;
      stats.isActive = row.is_active !== false;
      stats.base = counts;
    } else {
      stats.sports.set(String(row.sport), counts);
    }
  }
  return [...byUser.values()];
}

const CATEGORY_SIGNALS: Record<RankingCategory, readonly RankingSignal[]> = {
  general: GENERAL_SIGNALS,
  organizers: ORGANIZER_SIGNALS,
};

/** Counts of one scope: one sport (sport signals only) or 'all' (sum of sports + base). */
export function scopeCounts(stats: UserMonthStats, sport: RankingSport): SignalCounts {
  if (sport !== RANKING_ALL_SPORTS) {
    const counts = { ...(stats.sports.get(sport) ?? emptyCounts()) };
    for (const signal of Object.keys(counts) as RankingSignal[]) {
      if (!RANKING_SPORT_SIGNALS.includes(signal)) counts[signal] = 0;
    }
    return counts;
  }
  const total = { ...stats.base };
  for (const counts of stats.sports.values()) {
    for (const signal of RANKING_SPORT_SIGNALS) total[signal] += counts[signal];
  }
  return total;
}

export interface ScoredEntry {
  userId: string;
  sport: RankingSport;
  score: number;
  eligible: boolean;
  breakdown: RankingBreakdown;
}

const capped = (count: number, signal: RankingSignalConfig) =>
  signal.cap === null ? count : Math.min(count, signal.cap);

/**
 * Score of one category for one scope. Each signal adds min(count, cap) × weight; the total
 * never goes below 0. `activeDays` is the user's (it has no sport) and only gates eligibility
 * in per-sport scopes.
 */
export function scoreCategory(
  category: RankingCategory,
  counts: SignalCounts,
  activeDays: number,
  config: RankingConfig
): { score: number; eligible: boolean; breakdown: RankingBreakdown } {
  const section = config[category] as Record<RankingSignal, RankingSignalConfig>;
  const breakdown: RankingBreakdown = { counts: {}, points: {}, eligible: false };
  let total = 0;
  for (const signal of CATEGORY_SIGNALS[category]) {
    const count = counts[signal];
    if (count === 0) continue;
    const points = capped(count, section[signal]) * section[signal].weight;
    breakdown.counts[signal] = count;
    breakdown.points[signal] = points;
    total += points;
  }
  const meetups =
    category === 'general' ? counts.meetupAttended + counts.meetupJoined : counts.meetupHeld;
  breakdown.eligible =
    meetups >= config.eligibility.minMeetups && activeDays >= config.eligibility.minActiveDays;
  return { score: Math.max(0, total), eligible: breakdown.eligible, breakdown };
}

/** Whether a scope has anything for the category (rows with nothing are not stored). */
const hasSignals = (category: RankingCategory, counts: SignalCounts) =>
  CATEGORY_SIGNALS[category].some((signal) => counts[signal] !== 0);

/** Competition ranking (1, 2, 2, 4) by score, descending. Ties share a position. */
export function competitionRanks<T extends { score: number; userId: string }>(
  rows: T[]
): Array<T & { rank: number }> {
  const sorted = [...rows].sort((a, b) => b.score - a.score || a.userId.localeCompare(b.userId));
  let previousScore: number | null = null;
  let previousRank = 0;
  return sorted.map((row, index) => {
    const rank = row.score === previousScore ? previousRank : index + 1;
    previousScore = row.score;
    previousRank = rank;
    return { ...row, rank };
  });
}

export interface RankedEntry extends ScoredEntry {
  /** null = stored but not ranked. */
  rank: number | null;
}

/**
 * Every row of one category for a month: per user, one per sport with activity plus 'all'.
 * Ranked per scope among eligible, active, not excluded users with score > 0.
 */
export function buildCategoryEntries(
  category: RankingCategory,
  users: UserMonthStats[],
  config: RankingConfig
): RankedEntry[] {
  const scopes = new Map<RankingSport, Array<ScoredEntry & { rankable: boolean }>>();
  for (const stats of users) {
    const sports: RankingSport[] = [RANKING_ALL_SPORTS, ...([...stats.sports.keys()] as RankingSport[])];
    for (const sport of sports) {
      const counts = scopeCounts(stats, sport);
      if (!hasSignals(category, counts)) continue;
      const scored = scoreCategory(category, counts, stats.base.activeDay, config);
      const entry = {
        userId: stats.userId,
        sport,
        ...scored,
        rankable: scored.eligible && scored.score > 0 && !stats.excluded && stats.isActive,
      };
      const list = scopes.get(sport) ?? [];
      list.push(entry);
      scopes.set(sport, list);
    }
  }

  const output: RankedEntry[] = [];
  for (const entries of scopes.values()) {
    const ranks = new Map(competitionRanks(entries.filter((e) => e.rankable)).map((e) => [e.userId, e.rank]));
    for (const entry of entries) {
      output.push({
        userId: entry.userId,
        sport: entry.sport,
        score: entry.score,
        eligible: entry.eligible,
        breakdown: entry.breakdown,
        rank: ranks.get(entry.userId) ?? null,
      });
    }
  }
  return output;
}

export function buildRankingEntries(
  users: UserMonthStats[],
  config: RankingConfig
): Record<RankingCategory, RankedEntry[]> {
  const result = {} as Record<RankingCategory, RankedEntry[]>;
  for (const category of RANKING_CATEGORIES) result[category] = buildCategoryEntries(category, users, config);
  return result;
}
