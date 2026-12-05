import {
  GROUP_OVERVIEW_MEMBERS,
  isGroupManager,
  RESERVED_PUBLIC_GROUP_SLUGS,
  slugifyGroupName,
  type CursorPage,
  type GroupDetail,
  type GroupMember,
  type GroupMemberStatus,
  type GroupMembership,
  type GroupOverview,
  type GroupRole,
  type GroupSort,
  type GroupSport,
  type GroupSummary,
  type GroupType,
  type JoinPolicy,
  type Level,
  type PublicGroupDetail,
  type Sex,
  type ShowJoinConfirmation,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { cursorTimestampSql, toCursorPage, type Cursor, type CursorParams } from './pagination';
import {
  iso,
  nameMatchesSql,
  namePattern,
  toUserSummary,
  USER_SUMMARY_COLUMNS,
  USER_SUMMARY_JOIN,
  type UserSummaryRow,
} from './users';

/**
 * Groups as people see them (private and public tiers). Groups are created only from the
 * admin panel (lib/admin-groups.ts); membership changes live in lib/group-members.ts.
 *
 * Visibility: an inactive group (admin soft delete) is invisible to everyone. A public group is
 * visible to everybody; a private one only to its members (active or pending) and to people
 * with a pending invitation. Everything else answers 404, never 403.
 *
 * member_count is recomputed (`refreshMemberCount`) inside every transaction that changes the
 * active members, while the group row is locked (`lockGroup`), so it never drifts.
 */

// ── Columns and serializers ────────────────────────────────────────────────────

/** Needs `groups g` + GROUP_JOIN. */
export const GROUP_SUMMARY_COLUMNS = `g.id, g.slug, g.name, g.type, g.visibility, g.join_policy,
       g.municipality_id, gmun.name AS municipality_name, gmun.province_name,
       g.member_count, g.main_image_path_base,
       COALESCE(
         (SELECT json_agg(json_build_object(
                   'sport', gs.sport, 'levels', gs.levels,
                   'discipline_slugs', gs.discipline_slugs, 'is_primary', gs.is_primary)
                 ORDER BY gs.is_primary DESC, gs.sport)
          FROM group_sports gs WHERE gs.group_id = g.id),
         '[]'
       ) AS sports`;

export const GROUP_DETAIL_COLUMNS = `${GROUP_SUMMARY_COLUMNS},
       g.description, g.website_url, g.instagram_url, g.max_meetup_participants,
       g.attendance_enabled, g.sexes, g.show_join_confirmation, g.created_at, g.main_image_credit,
       ARRAY(SELECT gim.image_path_base FROM group_images gim WHERE gim.group_id = g.id
             ORDER BY gim.display_order, gim.created_at, gim.id) AS image_path_bases`;

export const GROUP_JOIN = 'LEFT JOIN municipalities gmun ON gmun.id = g.municipality_id';

/** The viewer's membership: `LEFT JOIN group_members me ON me.group_id = g.id AND me.user_id = $n`. */
export const myMembershipJoin = (viewerParam: string) =>
  `LEFT JOIN group_members me ON me.group_id = g.id AND me.user_id = ${viewerParam}::uuid`;

/** A private-tier viewer can see the group (needs `me` from myMembershipJoin). */
export const visibleToViewerSql = (viewerParam: string) => `g.is_active AND (
         g.visibility = 'public' OR me.user_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM group_invitations vi WHERE vi.group_id = g.id
                    AND vi.invitee_id = ${viewerParam}::uuid AND vi.status = 'pending'))`;

export interface GroupSportRow {
  sport: SportSlug;
  levels: Level[];
  discipline_slugs: GroupSport['disciplines'];
  is_primary: boolean;
}

export interface GroupSummaryRow {
  id: string;
  slug: string;
  name: string;
  type: GroupType;
  visibility: Visibility;
  join_policy: JoinPolicy;
  municipality_id: string | null;
  municipality_name: string | null;
  province_name: string | null;
  member_count: number;
  main_image_path_base: string | null;
  sports: GroupSportRow[];
  my_status?: GroupMemberStatus | null;
  my_role?: GroupRole | null;
}

export interface GroupDetailRow extends GroupSummaryRow {
  description: string | null;
  website_url: string | null;
  instagram_url: string | null;
  max_meetup_participants: number;
  attendance_enabled: boolean;
  sexes: Sex[] | null;
  show_join_confirmation: ShowJoinConfirmation;
  created_at: Date;
  /** Gallery path bases in display order (absent in older fixtures). */
  image_path_bases?: string[] | null;
  /** Credit of an imported Commons cover (absent in older fixtures). */
  main_image_credit?: string | null;
}

export const toGroupSport = (s: GroupSportRow): GroupSport => ({
  sport: s.sport,
  levels: s.levels ?? [],
  disciplines: s.discipline_slugs ?? [],
  isPrimary: s.is_primary,
});

const toMembership = (row: GroupSummaryRow): GroupMembership | null =>
  row.my_status && row.my_role ? { status: row.my_status, role: row.my_role } : null;

export function toGroupSummary(row: GroupSummaryRow, distanceKm: number | null = null): GroupSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    type: row.type,
    visibility: row.visibility,
    joinPolicy: row.join_policy,
    municipality: row.municipality_id
      ? { id: row.municipality_id, name: row.municipality_name ?? '', provinceName: row.province_name ?? '' }
      : null,
    sports: (row.sports ?? []).map(toGroupSport),
    memberCount: Number(row.member_count),
    mainImagePathBase: row.main_image_path_base,
    membership: toMembership(row),
    distanceKm,
  };
}

export function toGroupDetail(row: GroupDetailRow): GroupDetail {
  return {
    ...toGroupSummary(row),
    description: row.description,
    websiteUrl: row.website_url,
    instagramUrl: row.instagram_url,
    maxMeetupParticipants: row.max_meetup_participants,
    attendanceEnabled: row.attendance_enabled,
    sexes: row.sexes,
    showJoinConfirmation: row.show_join_confirmation,
    images: row.image_path_bases ?? [],
    mainImageCredit: row.main_image_credit ?? null,
    createdAt: iso(row.created_at) as string,
  };
}

// ── Members ────────────────────────────────────────────────────────────────────

/**
 * Members sort: owner, admins, then members, each by name. The cursor key is this same text
 * expression (role rank digit + name), so ORDER BY and the keyset comparison always agree.
 */
export const MEMBER_SORT_SQL = `((CASE gm.role WHEN 'owner' THEN '0' WHEN 'admin' THEN '1' ELSE '2' END) || p.name)`;

export interface GroupMemberRow extends UserSummaryRow {
  role: GroupRole;
  status: GroupMemberStatus;
  joined_at: Date;
  requested_at: Date | null;
  sort_k: string;
}

export const toGroupMember = (row: GroupMemberRow): GroupMember => ({
  ...toUserSummary(row),
  role: row.role,
  status: row.status,
  joinedAt: iso(row.joined_at) as string,
  requestedAt: iso(row.requested_at),
});

/**
 * Members of a group with `status`, block-filtered for the viewer, inactive accounts hidden.
 * Active: owner, admins, members by name. Pending: oldest request first (keyset on requested_at).
 */
export async function listGroupMembers(
  viewer: string,
  groupId: string,
  status: GroupMemberStatus,
  { limit, cursor }: CursorParams,
  db: Queryable = { query }
): Promise<CursorPage<GroupMember>> {
  const pending = status === 'pending';
  const sortKey = pending ? cursorTimestampSql('COALESCE(gm.requested_at, gm.joined_at)') : MEMBER_SORT_SQL;
  const keyset = pending
    ? `($4::timestamptz IS NULL OR (COALESCE(gm.requested_at, gm.joined_at), gm.user_id) > ($4::timestamptz, $5::uuid))`
    : `($4::text IS NULL OR (${MEMBER_SORT_SQL}, gm.user_id) > ($4::text, $5::uuid))`;
  const order = pending
    ? 'COALESCE(gm.requested_at, gm.joined_at), gm.user_id'
    : `${MEMBER_SORT_SQL}, gm.user_id`;
  const result = await db.query<GroupMemberRow>(
    `SELECT ${USER_SUMMARY_COLUMNS}, gm.role, gm.status, gm.joined_at, gm.requested_at,
            ${sortKey} AS sort_k
     FROM group_members gm
     JOIN profiles p ON p.user_id = gm.user_id AND p.is_active
     ${USER_SUMMARY_JOIN}
     WHERE gm.group_id = $2 AND gm.status = $3
       AND ${blockedEitherWaySql('$1', 'gm.user_id')}
       AND ${keyset}
     ORDER BY ${order}
     LIMIT $6`,
    [viewer, groupId, status, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(result.rows, limit, toGroupMember, (row) => ({ k: row.sort_k, id: row.user_id }));
}

// ── Access ─────────────────────────────────────────────────────────────────────

export interface GroupAccess {
  id: string;
  slug: string;
  name: string;
  visibility: Visibility;
  joinPolicy: JoinPolicy;
  myRole: GroupRole | null;
  myStatus: GroupMemberStatus | null;
  pendingInvitationId: string | null;
  /** Public, or the viewer is a member / has a pending invitation. */
  visible: boolean;
}

/**
 * The group as `viewer` relates to it; null when it does not exist or is inactive. With
 * `forUpdate` the group row is locked until the transaction ends (membership changes).
 */
export async function getGroupAccess(
  viewer: string,
  groupId: string,
  db: Queryable = { query },
  { forUpdate = false } = {}
): Promise<GroupAccess | null> {
  const group = await db.query<{
    id: string;
    slug: string;
    name: string;
    visibility: Visibility;
    join_policy: JoinPolicy;
  }>(
    `SELECT id, slug, name, visibility, join_policy FROM groups
     WHERE id = $1 AND is_active${forUpdate ? ' FOR UPDATE' : ''}`,
    [groupId]
  );
  const g = group.rows[0];
  if (!g) return null;
  const mine = await db.query<{ role: GroupRole | null; status: GroupMemberStatus | null; invitation_id: string | null }>(
    `SELECT gm.role, gm.status,
            (SELECT gi.id FROM group_invitations gi WHERE gi.group_id = $1 AND gi.invitee_id = $2
             AND gi.status = 'pending') AS invitation_id
     FROM (SELECT 1) one
     LEFT JOIN group_members gm ON gm.group_id = $1 AND gm.user_id = $2`,
    [groupId, viewer]
  );
  const m = mine.rows[0] ?? { role: null, status: null, invitation_id: null };
  return {
    id: g.id,
    slug: g.slug,
    name: g.name,
    visibility: g.visibility,
    joinPolicy: g.join_policy,
    myRole: m.role ?? null,
    myStatus: m.status ?? null,
    pendingInvitationId: m.invitation_id ?? null,
    visible: g.visibility === 'public' || m.status !== null || m.invitation_id !== null,
  };
}

/** The viewer's role if they are an ACTIVE member, else null. */
export const activeRole = (access: GroupAccess | null): GroupRole | null =>
  access && access.myStatus === 'active' ? access.myRole : null;

/** Recomputes groups.member_count from the active memberships (call while the group is locked). */
export async function refreshMemberCount(db: Queryable, groupId: string): Promise<void> {
  await db.query(
    `UPDATE groups SET member_count =
       (SELECT COUNT(*) FROM group_members WHERE group_id = $1 AND status = 'active')
     WHERE id = $1`,
    [groupId]
  );
}

// ── Search ─────────────────────────────────────────────────────────────────────

export interface GroupFilters {
  q: string | null;
  sport: SportSlug | null;
  discipline: string | null;
  level: Level | null;
  municipalityId: string | null;
  provinceCode: string | null;
  /** Towns within the `near` radius with their distance (km); null = no geo filter. */
  near: Map<string, number> | null;
  /** Private only: my active groups. */
  mine: boolean;
}

/** Cursor tag of `sort=members` (name-sorted cursors carry none, as before the option existed). */
export const MEMBERS_SORT_TAG = 'members';

/** Key of a members cursor: `<member_count>:<name>`. */
const MEMBERS_KEY_RE = /^(\d{1,9}):([\s\S]+)$/;

/** (member_count, name) from a `sort=members` cursor key, or null when it is malformed. */
export function parseMembersCursorKey(k: string): { count: number; name: string } | null {
  const match = MEMBERS_KEY_RE.exec(k);
  return match ? { count: Number(match[1]), name: match[2] } : null;
}

/**
 * Group search. `sort` name (default): by name (keyset on name, id). `sort` members: most
 * members first, then name (keyset on member_count DESC, name, id; the cursor carries the
 * `members` tag and `<count>:<name>` as key). `viewer` null = public tier: only public groups
 * and no membership. Sport filters match a group_sports row; a group that lists no levels (or
 * no disciplines) for that sport caters for all of them.
 */
export async function searchGroups(
  viewer: string | null,
  filters: GroupFilters,
  { limit, cursor }: CursorParams,
  sort: GroupSort = 'name'
): Promise<CursorPage<GroupSummary>> {
  const isPublic = viewer === null;
  const byMembers = sort === 'members';
  const membershipCols = isPublic ? 'NULL AS my_status, NULL AS my_role' : 'me.status AS my_status, me.role AS my_role';
  const membershipJoin = isPublic ? '' : myMembershipJoin('$1');
  // Public: $1 is always NULL (referenced so its type is known).
  const visibility = isPublic
    ? "$1::uuid IS NULL AND g.is_active AND g.visibility = 'public'"
    : visibleToViewerSql('$1');
  const mineSql = isPublic ? '' : "AND (NOT $12::boolean OR me.status = 'active')";

  const membersKey = byMembers && cursor ? parseMembersCursorKey(cursor.k) : null;
  const params: unknown[] = [
    viewer,
    namePattern(filters.q),
    filters.sport,
    filters.discipline,
    filters.level,
    filters.municipalityId,
    filters.provinceCode,
    filters.near ? [...filters.near.keys()] : null,
    byMembers ? (membersKey?.name ?? null) : (cursor?.k ?? null),
    cursor?.id ?? null,
    limit + 1,
    ...(isPublic ? [] : [filters.mine]),
  ];
  let keyset = '($9::text IS NULL OR (g.name, g.id) > ($9::text, $10::uuid))';
  let order = 'g.name, g.id';
  if (byMembers) {
    params.push(membersKey?.count ?? null);
    const countParam = '$' + String(params.length) + '::int';
    // Mixed directions, so no row comparison: fewer members, or same count and later (name, id).
    keyset = `($9::text IS NULL OR g.member_count < ${countParam}
            OR (g.member_count = ${countParam} AND (g.name, g.id) > ($9::text, $10::uuid)))`;
    order = 'g.member_count DESC, g.name, g.id';
  }

  const result = await query<GroupSummaryRow>(
    `SELECT ${GROUP_SUMMARY_COLUMNS}, ${membershipCols}
     FROM groups g
     ${GROUP_JOIN}
     ${membershipJoin}
     WHERE ${visibility}
       ${mineSql}
       AND ($2::text IS NULL OR ${nameMatchesSql('g.name', '$2')})
       AND (($3::text IS NULL AND $4::text IS NULL AND $5::text IS NULL)
            OR EXISTS (SELECT 1 FROM group_sports fs WHERE fs.group_id = g.id
                       AND ($3::text IS NULL OR fs.sport = $3)
                       AND ($4::text IS NULL OR fs.discipline_slugs = '{}' OR $4 = ANY(fs.discipline_slugs))
                       AND ($5::text IS NULL OR fs.levels = '{}' OR $5 = ANY(fs.levels))))
       AND ($6::char(5) IS NULL OR g.municipality_id = $6)
       AND ($7::char(2) IS NULL OR gmun.province_code = $7)
       AND ($8::char(5)[] IS NULL OR g.municipality_id = ANY($8::char(5)[]))
       AND ${keyset}
     ORDER BY ${order}
     LIMIT $11`,
    params
  );
  const cursorOf = (row: GroupSummaryRow): Cursor =>
    byMembers
      ? { k: `${Number(row.member_count)}:${row.name}`, id: row.id, s: MEMBERS_SORT_TAG }
      : { k: row.name, id: row.id };
  return toCursorPage(
    result.rows,
    limit,
    (row) => toGroupSummary(row, row.municipality_id ? (filters.near?.get(row.municipality_id) ?? null) : null),
    cursorOf
  );
}

// ── Detail ─────────────────────────────────────────────────────────────────────

interface OverviewRow extends GroupDetailRow {
  pending_invitation_id: string | null;
  admins_count: number | string;
  pending_count: number | string;
  /** The group chat when the viewer is a current member of it (absent in older fixtures). */
  conversation_id?: string | null;
}

/**
 * Overview of a group by id or slug, as `viewer` sees it; null when not visible (404).
 * Includes the first members (block-filtered) and, for owner / admins, the pending requests count.
 */
export async function getGroupOverview(viewer: string, idOrSlug: string, byId: boolean): Promise<GroupOverview | null> {
  const result = await query<OverviewRow>(
    `SELECT ${GROUP_DETAIL_COLUMNS}, me.status AS my_status, me.role AS my_role,
            (SELECT gi.id FROM group_invitations gi WHERE gi.group_id = g.id AND gi.invitee_id = $1
             AND gi.status = 'pending') AS pending_invitation_id,
            (SELECT COUNT(*) FROM group_members a WHERE a.group_id = g.id AND a.status = 'active'
             AND a.role IN ('owner', 'admin')) AS admins_count,
            (SELECT COUNT(*) FROM group_members r WHERE r.group_id = g.id AND r.status = 'pending') AS pending_count,
            (SELECT c.id FROM conversations c
             JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1::uuid AND cm.left_at IS NULL
             WHERE c.group_id = g.id) AS conversation_id
     FROM groups g
     ${GROUP_JOIN}
     ${myMembershipJoin('$1')}
     WHERE ${byId ? 'g.id = $2::uuid' : 'g.slug = $2'}
       AND ${visibleToViewerSql('$1')}`,
    [viewer, idOrSlug]
  );
  const row = result.rows[0];
  if (!row) return null;

  const members = await listGroupMembers(viewer, row.id, 'active', {
    limit: GROUP_OVERVIEW_MEMBERS,
    cursor: null,
  });
  const manager = row.my_status === 'active' && isGroupManager(row.my_role);
  return {
    ...toGroupDetail(row),
    members: members.items,
    counts: {
      members: Number(row.member_count),
      admins: Number(row.admins_count),
      pendingRequests: manager ? Number(row.pending_count) : null,
    },
    pendingInvitationId: row.pending_invitation_id,
    // Only for active members (a pending / left member may still have a stale chat row).
    conversationId: row.my_status === 'active' ? (row.conversation_id ?? null) : null,
  };
}

/** Public detail by slug (public, active groups only; no members). */
export async function getPublicGroup(slug: string): Promise<PublicGroupDetail | null> {
  const result = await query<GroupDetailRow>(
    `SELECT ${GROUP_DETAIL_COLUMNS}, NULL AS my_status, NULL AS my_role
     FROM groups g
     ${GROUP_JOIN}
     WHERE g.slug = $1 AND g.is_active AND g.visibility = 'public'`,
    [slug]
  );
  const row = result.rows[0];
  return row ? { ...toGroupDetail(row), counts: { members: Number(row.member_count) } } : null;
}

// ── Slugs ──────────────────────────────────────────────────────────────────────

/** Slug syntax accepted in URLs (what slugifyGroupName produces, plus a numeric suffix). */
export const isGroupSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 140 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);

/**
 * A free slug for `name`: the base, or base-2, base-3… Call it inside the creating transaction
 * after `lockGroupSlugs` so two admins creating "Trail Vigo" at once cannot collide.
 */
/**
 * Slugs that clash with fixed routes under /groups/ (e.g. /private/groups/suggestions, the public
 * city directory /groups/cities · /grupos/ciudades and GET /api/public/groups/cities).
 * A group named like one of them gets the -2 suffix instead.
 */
export const RESERVED_GROUP_SLUGS: ReadonlySet<string> = new Set([
  'suggestions',
  'new',
  'mine',
  'discover',
  ...RESERVED_PUBLIC_GROUP_SLUGS,
]);

export async function uniqueGroupSlug(db: Queryable, name: string): Promise<string> {
  const base = slugifyGroupName(name);
  // The base only holds [a-z0-9-], so it can never carry LIKE wildcards.
  const taken = await db.query<{ slug: string }>(
    `SELECT slug FROM groups WHERE slug = $1 OR slug LIKE $2`,
    [base, `${base}-%`]
  );
  const used = new Set(taken.rows.map((r) => r.slug));
  if (RESERVED_GROUP_SLUGS.has(base)) used.add(base);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** Serialises slug allocation until the transaction ends. */
export async function lockGroupSlugs(db: Queryable): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('groups:slug', 0))");
}
