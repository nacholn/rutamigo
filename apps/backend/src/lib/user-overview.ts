import {
  USER_ACTIVITY_LIMIT,
  type ActivityVisibility,
  type ProfileSport,
  type ProfileVisibility,
  type UserActivity,
  type UserOverview,
} from '@rutamigo/config';
import { query } from './db';
import { MEETUP_JOIN, MEETUP_SUMMARY_COLUMNS, toMeetupSummary, viewerJoins, visibleMeetupSql, type MeetupSummaryRow } from './meetups';
import { canSeeActivityOf, canSeeFullProfile } from './privacy';
import { getRelationship, iso, toUserSummary, USER_SUMMARY_COLUMNS, USER_SUMMARY_JOIN, type UserSummaryRow } from './users';

/**
 * Another person's profile as the viewer may see it (GET /api/private/users/:userId/overview),
 * with the privacy rules of lib/privacy.ts. Lives apart from users.ts because the activity
 * reuses the meetup queries (meetups.ts already depends on users.ts).
 */

interface OverviewRow extends UserSummaryRow {
  bio: string | null;
  created_at: Date;
  friends_count: number | string;
  profile_visibility: ProfileVisibility;
  activity_visibility: ActivityVisibility;
  sports: {
    sport: ProfileSport['sport'];
    level: ProfileSport['level'];
    discipline_slugs: ProfileSport['disciplines'];
    pace_sec_per_km: number | null;
    is_primary: boolean;
  }[];
}

/**
 * Meetups `owner` is signed up for (seat taken, not the waitlist) that `viewer` may see anyway
 * (usual meetup visibility and blocks): the next ones (scheduled / in progress, soonest first)
 * and the latest finished ones. Cancelled meetups never appear. Call it only once
 * canSeeActivity allowed it.
 */
export async function getUserActivity(viewer: string, owner: string, limit = USER_ACTIVITY_LIMIT): Promise<UserActivity> {
  const run = (upcoming: boolean) =>
    query<MeetupSummaryRow>(
      `/* user:activity */ SELECT ${MEETUP_SUMMARY_COLUMNS}, mine.status AS my_status
       FROM meetup_participants ap
       JOIN meetups m ON m.id = ap.meetup_id
       ${MEETUP_JOIN}
       ${viewerJoins('$1')}
       WHERE ap.user_id = $2 AND ap.status = 'signed_up'
         AND ${visibleMeetupSql('$1')}
         AND m.status ${upcoming ? "IN ('scheduled', 'in_progress')" : "= 'finished'"}
       ORDER BY m.starts_at ${upcoming ? 'ASC' : 'DESC'}, m.id
       LIMIT $3`,
      [viewer, owner, limit]
    );
  const [upcoming, recent] = await Promise.all([run(true), run(false)]);
  return {
    upcoming: upcoming.rows.map((r) => toMeetupSummary(r, viewer)),
    recent: recent.rows.map((r) => toMeetupSummary(r, viewer)),
  };
}

/**
 * Public profile of `userId` seen by `viewer`. null when it does not exist, is inactive or
 * deleted, or blocked the viewer (all look the same: "not available"). If the viewer blocked
 * them, only the minimal profile comes back so they can unblock. A friends-only profile seen by
 * a non-friend is `restricted`: name, avatar, town and sports only. `activity` follows
 * activity_visibility.
 */
export async function getUserOverview(viewer: string, userId: string): Promise<UserOverview | null> {
  const relation = await getRelationship(viewer, userId);
  if (relation.relationship === 'blocked_me') return null;

  const result = await query<OverviewRow>(
    `SELECT ${USER_SUMMARY_COLUMNS}, p.bio, p.created_at, p.profile_visibility, p.activity_visibility,
            COALESCE(
              (SELECT json_agg(json_build_object(
                        'sport', ps.sport, 'level', ps.level,
                        'discipline_slugs', ps.discipline_slugs,
                        'pace_sec_per_km', ps.pace_sec_per_km, 'is_primary', ps.is_primary)
                      ORDER BY ps.is_primary DESC, ps.sport)
               FROM profile_sports ps WHERE ps.user_id = p.user_id),
              '[]'
            ) AS sports,
            (SELECT COUNT(*) FROM friendships f
             JOIN profiles fp ON fp.user_id = f.friend_id AND fp.is_active AND fp.deleted_at IS NULL
             WHERE f.user_id = p.user_id) AS friends_count
     FROM profiles p ${USER_SUMMARY_JOIN}
     WHERE p.user_id = $1 AND p.is_active AND p.deleted_at IS NULL`,
    [userId]
  );
  const row = result.rows[0];
  if (!row) return null;

  const minimal = relation.relationship === 'blocked_by_me';
  const who = { isSelf: relation.relationship === 'self', isFriend: relation.relationship === 'friends' };
  const settings = {
    profileVisibility: row.profile_visibility ?? 'public',
    activityVisibility: row.activity_visibility ?? 'public',
  };
  const restricted = !minimal && !canSeeFullProfile(settings.profileVisibility, who);
  const showActivity = !minimal && !restricted && canSeeActivityOf(settings, who);
  const hidden = minimal || restricted;

  return {
    ...toUserSummary(row),
    bio: hidden ? null : row.bio,
    sports: minimal
      ? []
      : row.sports.map((s) => ({
          sport: s.sport,
          level: s.level,
          disciplines: s.discipline_slugs,
          paceSecPerKm: s.pace_sec_per_km,
          isPrimary: s.is_primary,
        })),
    counts: hidden ? null : { friends: Number(row.friends_count) },
    memberSince: iso(row.created_at) as string,
    relationship: relation.relationship,
    requestId: relation.requestId,
    restricted,
    activity: showActivity ? await getUserActivity(viewer, userId) : null,
  };
}
