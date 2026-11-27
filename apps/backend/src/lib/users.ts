import {
  normalizeSearch,
  type BlockedUser,
  type CursorPage,
  type ProfileSport,
  type Relationship,
  type SportSlug,
  type UserOverview,
  type UserSearchItem,
  type UserSummary,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';

/**
 * Other people as the social block shows them. Public data only: name, avatar, town, sports and
 * bio, never email, birth date, sex or activity timestamps.
 */

/** Columns of a UserSummary. Needs `profiles p LEFT JOIN municipalities m ON m.id = p.municipality_id`. */
export const USER_SUMMARY_COLUMNS = `p.user_id, p.name, p.avatar_path_base,
       p.municipality_id, m.name AS municipality_name, m.province_name,
       (SELECT ps.sport FROM profile_sports ps WHERE ps.user_id = p.user_id
        ORDER BY ps.is_primary DESC, ps.sport LIMIT 1) AS primary_sport`;

export const USER_SUMMARY_JOIN = 'LEFT JOIN municipalities m ON m.id = p.municipality_id';

export interface UserSummaryRow {
  user_id: string;
  name: string;
  avatar_path_base: string | null;
  municipality_id: string | null;
  municipality_name: string | null;
  province_name: string | null;
  primary_sport: SportSlug | null;
}

export function toUserSummary(row: UserSummaryRow): UserSummary {
  return {
    userId: row.user_id,
    name: row.name,
    avatarPathBase: row.avatar_path_base,
    municipality: row.municipality_id
      ? { id: row.municipality_id, name: row.municipality_name ?? '', provinceName: row.province_name ?? '' }
      : null,
    primarySport: row.primary_sport,
  };
}

export const iso = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

export const MAX_NAME_QUERY_LENGTH = 100;

/**
 * Accent- and case-insensitive "name contains" (same normalisation as normalizeSearch and
 * municipalities.search_name). The parameter must hold `%${normalizeSearch(text)}%`, which can
 * never carry LIKE wildcards.
 */
export const nameMatchesSql = (column: string, param: string) =>
  `regexp_replace(lower(unaccent(${column})), '[^a-z0-9ñç]+', ' ', 'g') LIKE ${param}`;

/** LIKE pattern for `nameMatchesSql`, or null when the text has nothing searchable. */
export function namePattern(text: string | null | undefined): string | null {
  const q = normalizeSearch(text ?? '');
  return q ? `%${q}%` : null;
}

/** Profiles of the given ids (existence and active state), keyed by user id. */
export async function getProfileStates(
  ids: string[],
  db: Queryable = { query }
): Promise<Map<string, { isActive: boolean }>> {
  const result = await db.query<{ user_id: string; is_active: boolean }>(
    'SELECT user_id, is_active FROM profiles WHERE user_id = ANY($1::uuid[])',
    [ids]
  );
  return new Map(result.rows.map((r) => [r.user_id, { isActive: r.is_active }]));
}

export async function getUserSummary(
  userId: string,
  db: Queryable = { query }
): Promise<UserSummary | null> {
  const result = await db.query<UserSummaryRow>(
    `SELECT ${USER_SUMMARY_COLUMNS} FROM profiles p ${USER_SUMMARY_JOIN} WHERE p.user_id = $1`,
    [userId]
  );
  return result.rows[0] ? toUserSummary(result.rows[0]) : null;
}

export interface RelationshipState {
  relationship: Relationship;
  requestId: string | null;
}

/** How `viewer` relates to `other` (blocks first, then friendship, then pending requests). */
export async function getRelationship(
  viewer: string,
  other: string,
  db: Queryable = { query }
): Promise<RelationshipState> {
  if (viewer === other) return { relationship: 'self', requestId: null };
  const result = await db.query<{
    blocked_by_me: boolean;
    blocked_me: boolean;
    friends: boolean;
    incoming_id: string | null;
    outgoing_id: string | null;
  }>(
    `SELECT
       EXISTS (SELECT 1 FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2) AS blocked_by_me,
       EXISTS (SELECT 1 FROM blocked_users WHERE blocker_id = $2 AND blocked_id = $1) AS blocked_me,
       EXISTS (SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2) AS friends,
       (SELECT id FROM friend_requests
        WHERE requester_id = $2 AND addressee_id = $1 AND status = 'pending') AS incoming_id,
       (SELECT id FROM friend_requests
        WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending') AS outgoing_id`,
    [viewer, other]
  );
  const row = result.rows[0];
  if (!row) return { relationship: 'none', requestId: null };
  if (row.blocked_by_me) return { relationship: 'blocked_by_me', requestId: null };
  if (row.blocked_me) return { relationship: 'blocked_me', requestId: null };
  if (row.friends) return { relationship: 'friends', requestId: null };
  if (row.incoming_id) return { relationship: 'pending_incoming', requestId: row.incoming_id };
  if (row.outgoing_id) return { relationship: 'pending_outgoing', requestId: row.outgoing_id };
  return { relationship: 'none', requestId: null };
}

interface OverviewRow extends UserSummaryRow {
  bio: string | null;
  created_at: Date;
  friends_count: number | string;
  sports: {
    sport: ProfileSport['sport'];
    level: ProfileSport['level'];
    discipline_slugs: ProfileSport['disciplines'];
    pace_sec_per_km: number | null;
    is_primary: boolean;
  }[];
}

/**
 * Public profile of `userId` seen by `viewer`. null when it does not exist, is inactive or
 * blocked the viewer (all look the same: "not available"). If the viewer blocked them, only
 * the minimal profile comes back so they can unblock.
 */
export async function getUserOverview(viewer: string, userId: string): Promise<UserOverview | null> {
  const relation = await getRelationship(viewer, userId);
  if (relation.relationship === 'blocked_me') return null;

  const result = await query<OverviewRow>(
    `SELECT ${USER_SUMMARY_COLUMNS}, p.bio, p.created_at,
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
             JOIN profiles fp ON fp.user_id = f.friend_id AND fp.is_active
             WHERE f.user_id = p.user_id) AS friends_count
     FROM profiles p ${USER_SUMMARY_JOIN}
     WHERE p.user_id = $1 AND p.is_active`,
    [userId]
  );
  const row = result.rows[0];
  if (!row) return null;

  const minimal = relation.relationship === 'blocked_by_me';
  return {
    ...toUserSummary(row),
    bio: minimal ? null : row.bio,
    sports: minimal
      ? []
      : row.sports.map((s) => ({
          sport: s.sport,
          level: s.level,
          disciplines: s.discipline_slugs,
          paceSecPerKm: s.pace_sec_per_km,
          isPrimary: s.is_primary,
        })),
    counts: minimal ? null : { friends: Number(row.friends_count) },
    memberSince: iso(row.created_at) as string,
    relationship: relation.relationship,
    requestId: relation.requestId,
  };
}

interface SearchRow extends UserSummaryRow {
  is_friend: boolean;
  incoming: boolean;
  outgoing: boolean;
}

/**
 * People search: active users other than the viewer and never anyone blocked either way,
 * by name (accent-insensitive), sport and town. Sorted by name (keyset on name, user_id).
 */
export async function searchUsers(
  viewer: string,
  { q, sport, municipalityId }: { q: string | null; sport: SportSlug | null; municipalityId: string | null },
  { limit, cursor }: CursorParams
): Promise<CursorPage<UserSearchItem>> {
  const result = await query<SearchRow>(
    `SELECT ${USER_SUMMARY_COLUMNS},
            EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $1 AND f.friend_id = p.user_id) AS is_friend,
            EXISTS (SELECT 1 FROM friend_requests fr WHERE fr.requester_id = p.user_id
                    AND fr.addressee_id = $1 AND fr.status = 'pending') AS incoming,
            EXISTS (SELECT 1 FROM friend_requests fr WHERE fr.requester_id = $1
                    AND fr.addressee_id = p.user_id AND fr.status = 'pending') AS outgoing
     FROM profiles p ${USER_SUMMARY_JOIN}
     WHERE p.user_id <> $1
       AND p.is_active
       AND ${blockedEitherWaySql('$1', 'p.user_id')}
       AND ($2::text IS NULL OR ${nameMatchesSql('p.name', '$2')})
       AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM profile_sports s
                                        WHERE s.user_id = p.user_id AND s.sport = $3))
       AND ($4::char(5) IS NULL OR p.municipality_id = $4)
       AND ($5::text IS NULL OR (p.name, p.user_id) > ($5::text, $6::uuid))
     ORDER BY p.name, p.user_id
     LIMIT $7`,
    [viewer, namePattern(q), sport, municipalityId, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(
    result.rows,
    limit,
    (row) => ({
      ...toUserSummary(row),
      relationship: row.is_friend
        ? 'friends'
        : row.incoming
          ? 'pending_incoming'
          : row.outgoing
            ? 'pending_outgoing'
            : 'none',
    }),
    (row) => ({ k: row.name, id: row.user_id })
  );
}

interface BlockedRow extends UserSummaryRow {
  blocked_at: Date;
  cursor_k: string;
}

/** People the viewer blocked, most recent first (keyset on blocked_users.created_at). */
export async function listBlockedUsers(
  viewer: string,
  { limit, cursor }: CursorParams
): Promise<CursorPage<BlockedUser>> {
  const result = await query<BlockedRow>(
    `SELECT b.created_at AS blocked_at, ${cursorTimestampSql('b.created_at')} AS cursor_k,
            ${USER_SUMMARY_COLUMNS}
     FROM blocked_users b
     JOIN profiles p ON p.user_id = b.blocked_id
     ${USER_SUMMARY_JOIN}
     WHERE b.blocker_id = $1
       AND ($2::timestamptz IS NULL OR (b.created_at, b.blocked_id) < ($2::timestamptz, $3::uuid))
     ORDER BY b.created_at DESC, b.blocked_id DESC
     LIMIT $4`,
    [viewer, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(
    result.rows,
    limit,
    (row) => ({ ...toUserSummary(row), blockedAt: iso(row.blocked_at) as string }),
    (row) => ({ k: row.cursor_k, id: row.user_id })
  );
}
