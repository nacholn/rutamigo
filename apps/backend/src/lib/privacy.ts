import type {
  ActivityVisibility,
  FriendRequestPolicy,
  PrivacySettings,
  PrivacySettingsPatch,
  ProfileVisibility,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';

/**
 * Privacy rules of a profile (docs/features/FEATURE_PRIVACY.md). One place for "may the viewer
 * see this", reused by the overview, the people search, friend requests and the future feed:
 *
 * - profile:  self · or public · or friends-only and they are friends. Never across a block.
 * - activity: self · or `public` on a public profile · or `public | friends` for a friend.
 *   `private` = only the owner. A restricted profile never shows activity.
 * - people search: `show_in_people` (plus the usual active / not deleted / not blocked).
 * - friend requests: `friend_requests_from` (everyone · shared_groups · nobody).
 *
 * Owners that are inactive or deleted are never visible to anyone else.
 */

const PARAM_RE = /^\$\d+$/;
const ALIAS_RE = /^[a-z_][a-z0-9_]*$/;

function checkSqlArgs(fn: string, viewerParam: string, alias: string): void {
  if (!PARAM_RE.test(viewerParam)) throw new Error(`${fn}: invalid placeholder`);
  if (!ALIAS_RE.test(alias)) throw new Error(`${fn}: invalid alias`);
}

const friendsSql = (viewerParam: string, alias: string) =>
  `EXISTS (SELECT 1 FROM friendships pf WHERE pf.user_id = ${viewerParam}::uuid AND pf.friend_id = ${alias}.user_id)`;

/** The owner is someone others may see at all: active, not deleted, no block either way. */
const reachableSql = (viewerParam: string, alias: string) =>
  `(${alias}.is_active AND ${alias}.deleted_at IS NULL AND ${blockedEitherWaySql(viewerParam, `${alias}.user_id`)})`;

/**
 * SQL condition: the viewer (`viewerParam`, e.g. `'$1'`) may see the FULL profile of the
 * `profiles` row aliased `alias` (e.g. `'p'`). Both arguments are code and are checked.
 */
export function canSeeProfileSql(viewerParam: string, alias: string): string {
  checkSqlArgs('canSeeProfileSql', viewerParam, alias);
  return `(${alias}.user_id = ${viewerParam}::uuid OR (${reachableSql(viewerParam, alias)}
     AND (${alias}.profile_visibility = 'public' OR ${friendsSql(viewerParam, alias)})))`;
}

/**
 * SQL condition: the viewer may see the meetup attendance of the `profiles` row aliased `alias`.
 * Meant for the social feed (`JOIN profiles op ON … WHERE ${canSeeActivitySql('$1', 'op')}`);
 * the meetups themselves must still pass the usual meetup visibility.
 */
export function canSeeActivitySql(viewerParam: string, alias: string): string {
  checkSqlArgs('canSeeActivitySql', viewerParam, alias);
  return `(${alias}.user_id = ${viewerParam}::uuid OR (${reachableSql(viewerParam, alias)}
     AND ((${alias}.activity_visibility = 'public' AND ${alias}.profile_visibility = 'public')
          OR (${alias}.activity_visibility IN ('public', 'friends') AND ${friendsSql(viewerParam, alias)}))))`;
}

/** SQL condition: the `profiles` row aliased `alias` may appear in people search / suggestions. */
export function listedInPeopleSql(alias: string): string {
  if (!ALIAS_RE.test(alias)) throw new Error('listedInPeopleSql: invalid alias');
  return `(${alias}.is_active AND ${alias}.deleted_at IS NULL AND ${alias}.show_in_people)`;
}

// ── Pure rules (when the caller already knows the relationship) ─────────────────

export interface ViewerRelation {
  isSelf: boolean;
  isFriend: boolean;
}

export const canSeeFullProfile = (visibility: ProfileVisibility, { isSelf, isFriend }: ViewerRelation): boolean =>
  isSelf || visibility === 'public' || isFriend;

export function canSeeActivityOf(
  settings: { profileVisibility: ProfileVisibility; activityVisibility: ActivityVisibility },
  { isSelf, isFriend }: ViewerRelation
): boolean {
  if (isSelf) return true;
  if (settings.activityVisibility === 'private') return false;
  if (isFriend) return true;
  return settings.activityVisibility === 'public' && settings.profileVisibility === 'public';
}

// ── Checks by id ────────────────────────────────────────────────────────────────

async function check(sqlFor: (v: string, a: string) => string, viewerId: string, ownerId: string, db: Queryable) {
  const result = await db.query<{ allowed: boolean }>(
    `SELECT ${sqlFor('$1', 'p')} AS allowed FROM profiles p WHERE p.user_id = $2`,
    [viewerId, ownerId]
  );
  return result.rows[0]?.allowed === true;
}

/** Whether `viewerId` may see the full profile of `ownerId` (false when the owner is missing). */
export const canSeeProfile = (viewerId: string, ownerId: string, db: Queryable = { query }): Promise<boolean> =>
  check(canSeeProfileSql, viewerId, ownerId, db);

/** Whether `viewerId` may see the meetups `ownerId` goes to (false when the owner is missing). */
export const canSeeActivity = (viewerId: string, ownerId: string, db: Queryable = { query }): Promise<boolean> =>
  check(canSeeActivitySql, viewerId, ownerId, db);

/**
 * Whether `requester` may send `target` a friend request under the target's
 * friend_requests_from. `shared_groups` = both are active members of at least one active group.
 * Call it after the existence / block checks (a missing target answers false).
 */
export async function acceptsFriendRequestFrom(
  requester: string,
  target: string,
  db: Queryable = { query }
): Promise<boolean> {
  const result = await db.query<{ policy: FriendRequestPolicy; shares_group: boolean }>(
    `SELECT p.friend_requests_from AS policy,
            (p.friend_requests_from = 'shared_groups' AND EXISTS (
               SELECT 1 FROM group_members a
               JOIN group_members b ON b.group_id = a.group_id AND b.user_id = $1 AND b.status = 'active'
               JOIN groups g ON g.id = a.group_id AND g.is_active
               WHERE a.user_id = p.user_id AND a.status = 'active')) AS shares_group
     FROM profiles p
     WHERE p.user_id = $2`,
    [requester, target]
  );
  const row = result.rows[0];
  if (!row) return false;
  if (row.policy === 'everyone') return true;
  if (row.policy === 'shared_groups') return row.shares_group === true;
  return false;
}

// ── Settings ────────────────────────────────────────────────────────────────────

/** Settings field → profiles column. The only columns PATCH /me/privacy can write. */
const PRIVACY_COLUMNS = {
  profileVisibility: 'profile_visibility',
  showInPeople: 'show_in_people',
  activityVisibility: 'activity_visibility',
  friendRequestsFrom: 'friend_requests_from',
} as const satisfies Record<keyof PrivacySettings, string>;

export const PRIVACY_SELECT = `profile_visibility, show_in_people, activity_visibility, friend_requests_from`;

export interface PrivacyRow {
  profile_visibility: ProfileVisibility;
  show_in_people: boolean;
  activity_visibility: ActivityVisibility;
  friend_requests_from: FriendRequestPolicy;
}

export const toPrivacySettings = (row: PrivacyRow): PrivacySettings => ({
  profileVisibility: row.profile_visibility,
  showInPeople: row.show_in_people,
  activityVisibility: row.activity_visibility,
  friendRequestsFrom: row.friend_requests_from,
});

/** The user's settings, or null when they have no profile yet. */
export async function getPrivacySettings(userId: string, db: Queryable = { query }): Promise<PrivacySettings | null> {
  const result = await db.query<PrivacyRow>(`SELECT ${PRIVACY_SELECT} FROM profiles WHERE user_id = $1`, [userId]);
  return result.rows[0] ? toPrivacySettings(result.rows[0]) : null;
}

/** Applies a validated (non-empty) patch; returns the full settings, or null without a profile. */
export async function updatePrivacySettings(
  userId: string,
  patch: PrivacySettingsPatch,
  db: Queryable = { query }
): Promise<PrivacySettings | null> {
  const sets: string[] = [];
  const params: unknown[] = [userId];
  for (const [field, column] of Object.entries(PRIVACY_COLUMNS)) {
    const value = patch[field as keyof PrivacySettings];
    if (value === undefined) continue;
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length === 0) return getPrivacySettings(userId, db);
  const result = await db.query<PrivacyRow>(
    `UPDATE profiles SET ${sets.join(', ')} WHERE user_id = $1 RETURNING ${PRIVACY_SELECT}`,
    params
  );
  return result.rows[0] ? toPrivacySettings(result.rows[0]) : null;
}
