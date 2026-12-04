import type {
  SportSlug,
  UserStats,
  UserStatsLifetime,
  UserStatsSport,
  UserStatsTotals,
  UserStatsWeek,
} from '@rutamigo/config';
import { query } from './db';
import { canSeeActivitySql } from './privacy';

/**
 * Activity stats of a person (GET /api/private/users/:userId/stats, docs/features/FEATURE_PROFILE.md).
 *
 * "Attended" = a seat (`meetup_participants.status = 'signed_up'`, never the waitlist) in a
 * `finished` meetup, not marked `no_show` (attendance is optional, so an unmarked seat counts).
 * Distance / elevation / duration are the meetup's planned `distance_km`, `elevation_gain_m`
 * and `estimated_minutes` (filled from the route when it was created on one), falling back to
 * the route's `distance_km`, `elevation_gain_m` and `route_sports.estimated_minutes` for the
 * meetup's sport when the meetup left them empty. Weeks are ISO weeks (Monday) in Europe/Madrid.
 *
 * Aggregates only: they count every attended meetup (no meetup is identified), but the whole
 * block follows the owner's activityVisibility (lib/privacy.ts).
 */

const ATTENDED_SQL = `mp.status = 'signed_up' AND mp.attendance_status <> 'no_show' AND m.status = 'finished'`;

interface AccessRow {
  available: boolean;
  allowed: boolean;
}

interface WeekRow {
  week_start: string;
  meetups: string | number;
  distance_km: string | number;
  elevation_m: string | number;
  duration_min: string | number;
}

interface LifetimeRow {
  meetups: string | number;
  groups: string | number;
  friends: string | number;
  routes_created: string | number;
}

interface SportRow {
  sport: SportSlug;
  meetups: string | number;
}

export interface UserStatsOptions {
  sport: SportSlug | null;
  weeks: number;
}

const restrictedStats = (sport: SportSlug | null): UserStats => ({
  restricted: true,
  sport,
  weeks: null,
  totals: null,
  thisWeek: null,
  lifetime: null,
  sportsPracticed: null,
});

const toWeek = (row: WeekRow): UserStatsWeek => ({
  weekStart: row.week_start,
  meetups: Number(row.meetups),
  distanceKm: Number(row.distance_km),
  elevationM: Number(row.elevation_m),
  durationMin: Number(row.duration_min),
});

/** Sum of the weeks; distance in integer hundredths so floats never drift (0.1 + 0.2). */
export function sumWeeks(weeks: UserStatsTotals[]): UserStatsTotals {
  const total = weeks.reduce(
    (acc, w) => ({
      meetups: acc.meetups + w.meetups,
      distanceCm: acc.distanceCm + Math.round(w.distanceKm * 100),
      elevationM: acc.elevationM + w.elevationM,
      durationMin: acc.durationMin + w.durationMin,
    }),
    { meetups: 0, distanceCm: 0, elevationM: 0, durationMin: 0 }
  );
  return {
    meetups: total.meetups,
    distanceKm: total.distanceCm / 100,
    elevationM: total.elevationM,
    durationMin: total.durationMin,
  };
}

const ZERO: UserStatsTotals = { meetups: 0, distanceKm: 0, elevationM: 0, durationMin: 0 };

/**
 * Stats of `owner` as `viewer` may see them. null when the owner does not exist, is inactive or
 * deleted, or blocked the viewer (the route answers 404 user_not_available, as the overview).
 * `restricted` when their activity is not visible to the viewer (self always sees it).
 */
export async function getUserStats(
  viewer: string,
  owner: string,
  { sport, weeks }: UserStatsOptions,
  now: Date = new Date()
): Promise<UserStats | null> {
  const access = await query<AccessRow>(
    `/* stats:access */ SELECT
       (p.user_id = $1::uuid OR (p.is_active AND p.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM blocked_users b WHERE b.blocker_id = p.user_id AND b.blocked_id = $1::uuid))) AS available,
       ${canSeeActivitySql('$1', 'p')} AS allowed
     FROM profiles p
     WHERE p.user_id = $2`,
    [viewer, owner]
  );
  const row = access.rows[0];
  if (!row || !row.available) return null;
  if (!row.allowed) return restrictedStats(sport);

  const [weekRows, lifetimeRows, sportRows] = await Promise.all([
    query<WeekRow>(
      `/* stats:weeks */ WITH bounds AS (
         SELECT date_trunc('week', $3::timestamptz AT TIME ZONE 'Europe/Madrid')::date AS this_week
       ),
       series AS (
         SELECT generate_series((b.this_week - ($4::int - 1) * 7)::timestamp, b.this_week::timestamp, INTERVAL '1 week')::date AS week_start
         FROM bounds b
       ),
       done AS (
         SELECT date_trunc('week', m.starts_at AT TIME ZONE 'Europe/Madrid')::date AS week_start,
                COALESCE(m.distance_km, r.distance_km) AS distance_km,
                COALESCE(m.elevation_gain_m, r.elevation_gain_m) AS elevation_m,
                COALESCE(m.estimated_minutes, rs.estimated_minutes) AS duration_min
         FROM meetup_participants mp
         JOIN meetups m ON m.id = mp.meetup_id
         LEFT JOIN routes r ON r.id = m.route_id
         LEFT JOIN route_sports rs ON rs.route_id = m.route_id AND rs.sport = m.sport
         CROSS JOIN bounds b
         WHERE mp.user_id = $1 AND ${ATTENDED_SQL}
           AND ($2::text IS NULL OR m.sport = $2)
           AND m.starts_at >= ((b.this_week - ($4::int - 1) * 7)::timestamp AT TIME ZONE 'Europe/Madrid')
       )
       SELECT to_char(s.week_start, 'YYYY-MM-DD') AS week_start,
              COUNT(d.week_start) AS meetups,
              ROUND(COALESCE(SUM(d.distance_km), 0), 2) AS distance_km,
              COALESCE(SUM(d.elevation_m), 0) AS elevation_m,
              COALESCE(SUM(d.duration_min), 0) AS duration_min
       FROM series s
       LEFT JOIN done d ON d.week_start = s.week_start
       GROUP BY s.week_start
       ORDER BY s.week_start`,
      [owner, sport, now.toISOString(), weeks]
    ),
    query<LifetimeRow>(
      `/* stats:lifetime */ SELECT
         (SELECT COUNT(*) FROM meetup_participants mp JOIN meetups m ON m.id = mp.meetup_id
          WHERE mp.user_id = $1 AND ${ATTENDED_SQL} AND ($2::text IS NULL OR m.sport = $2)) AS meetups,
         (SELECT COUNT(*) FROM group_members gm JOIN groups g ON g.id = gm.group_id AND g.is_active
          WHERE gm.user_id = $1 AND gm.status = 'active'
            AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM group_sports gs WHERE gs.group_id = g.id AND gs.sport = $2))) AS groups,
         (SELECT COUNT(*) FROM friendships f
          JOIN profiles fp ON fp.user_id = f.friend_id AND fp.is_active AND fp.deleted_at IS NULL
          WHERE f.user_id = $1) AS friends,
         (SELECT COUNT(*) FROM routes r
          WHERE r.created_by = $1 AND r.is_published AND r.deleted_at IS NULL
            AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM route_sports rs WHERE rs.route_id = r.id AND rs.sport = $2))) AS routes_created`,
      [owner, sport]
    ),
    query<SportRow>(
      `/* stats:sports */ SELECT m.sport, COUNT(*) AS meetups
       FROM meetup_participants mp
       JOIN meetups m ON m.id = mp.meetup_id
       WHERE mp.user_id = $1 AND ${ATTENDED_SQL}
       GROUP BY m.sport
       ORDER BY COUNT(*) DESC, m.sport`,
      [owner]
    ),
  ]);

  const series = weekRows.rows.map(toWeek);
  const last = series[series.length - 1];
  const life = lifetimeRows.rows[0];
  const lifetime: UserStatsLifetime = {
    meetups: Number(life?.meetups ?? 0),
    groups: Number(life?.groups ?? 0),
    friends: Number(life?.friends ?? 0),
    routesCreated: Number(life?.routes_created ?? 0),
  };
  const sportsPracticed: UserStatsSport[] = sportRows.rows.map((r) => ({ sport: r.sport, meetups: Number(r.meetups) }));

  return {
    restricted: false,
    sport,
    weeks: series,
    totals: sumWeeks(series),
    thisWeek: last
      ? { meetups: last.meetups, distanceKm: last.distanceKm, elevationM: last.elevationM, durationMin: last.durationMin }
      : { ...ZERO },
    lifetime,
    sportsPracticed,
  };
}

/** Parses `?weeks=`: absent → default; otherwise an integer within [min, max], else null (400). */
export function parseStatsWeeks(raw: string | null, bounds: { default: number; min: number; max: number }): number | null {
  if (raw === null || raw === '') return bounds.default;
  if (!/^\d{1,3}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= bounds.min && n <= bounds.max ? n : null;
}
