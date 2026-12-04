import {
  GROUP_DEFAULT_MAX_MEETUP_PARTICIPANTS,
  type AdminGroup,
  type AdminGroupMember,
  type AdminGroupStatus,
  type GroupMemberStatus,
  type GroupPayload,
  type GroupRole,
  type GroupSport,
  type GroupType,
  type PaginatedData,
} from '@rutamigo/config';
import { syncGroupChatMembers } from './chat-membership';
import { query, withTransaction, type Queryable } from './db';
import { containsPattern } from './admin-users';
import {
  GROUP_DETAIL_COLUMNS,
  GROUP_JOIN,
  lockGroupSlugs,
  refreshMemberCount,
  toGroupDetail,
  uniqueGroupSlug,
  type GroupDetailRow,
} from './groups';
import { getProfileStates, iso } from './users';

/**
 * Groups in the admin panel. Only platform admins create groups (here, or by approving a
 * suggestion): a group is ALWAYS created with its owner membership in the same transaction.
 */

/** Admin payload for creation: name and sports are required (parseGroupPayload 'create'). */
export type NewGroup = GroupPayload & { name: string; sports: GroupSport[] };

/** GroupPayload key → groups column. The only columns an update can touch. */
const COLUMN_OF: Record<Exclude<keyof GroupPayload, 'sports'>, string> = {
  name: 'name',
  description: 'description',
  type: 'type',
  municipalityId: 'municipality_id',
  visibility: 'visibility',
  joinPolicy: 'join_policy',
  maxMeetupParticipants: 'max_meetup_participants',
  attendanceEnabled: 'attendance_enabled',
  sexes: 'sexes',
  websiteUrl: 'website_url',
  instagramUrl: 'instagram_url',
  metaDescription: 'meta_description',
  showJoinConfirmation: 'show_join_confirmation',
};

async function replaceGroupSports(db: Queryable, groupId: string, sports: GroupSport[]): Promise<void> {
  await db.query('DELETE FROM group_sports WHERE group_id = $1', [groupId]);
  for (const s of sports) {
    await db.query(
      `INSERT INTO group_sports (group_id, sport, levels, discipline_slugs, is_primary)
       VALUES ($1, $2, $3::text[], $4::text[], $5)`,
      [groupId, s.sport, s.levels, s.disciplines, s.isPrimary]
    );
  }
}

/**
 * Inserts the group, its sports and the owner (active) inside the caller's transaction, with a
 * unique slug (`name` → `name-2`…), or `options.slug` as is (the JSON import, which has checked
 * that it is free). The caller has checked that the owner is an active profile.
 */
export async function createGroupInTx(
  db: Queryable,
  group: NewGroup,
  ownerUserId: string,
  createdBy: string,
  options: { slug?: string } = {}
): Promise<{ id: string; slug: string }> {
  await lockGroupSlugs(db);
  const slug = options.slug ?? (await uniqueGroupSlug(db, group.name));
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO groups (name, slug, description, type, municipality_id, visibility, join_policy,
                         max_meetup_participants, attendance_enabled, sexes, website_url,
                         instagram_url, meta_description, show_join_confirmation, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[], $11, $12, $13, $14, $15)
     RETURNING id`,
    [
      group.name,
      slug,
      group.description ?? null,
      group.type ?? 'general',
      group.municipalityId ?? null,
      group.visibility ?? 'public',
      group.joinPolicy ?? 'open',
      group.maxMeetupParticipants ?? GROUP_DEFAULT_MAX_MEETUP_PARTICIPANTS,
      group.attendanceEnabled ?? true,
      group.sexes ?? null,
      group.websiteUrl ?? null,
      group.instagramUrl ?? null,
      group.metaDescription ?? null,
      group.showJoinConfirmation ?? 'ask',
      createdBy,
    ]
  );
  const id = inserted.rows[0].id;
  await replaceGroupSports(db, id, group.sports);
  await db.query(
    `INSERT INTO group_members (group_id, user_id, role, status, approved_by)
     VALUES ($1, $2, 'owner', 'active', $3)`,
    [id, ownerUserId, createdBy]
  );
  await refreshMemberCount(db, id);
  // Creates the group's conversation with the owner in it.
  await syncGroupChatMembers(db, id, [ownerUserId]);
  return { id, slug };
}

export type CreateGroupOutcome = { kind: 'owner_unavailable' } | { kind: 'created'; id: string; slug: string };

/** POST /api/webadmin/groups: the owner must be an active profile. */
export async function createGroup(group: NewGroup, ownerUserId: string, admin: string): Promise<CreateGroupOutcome> {
  return withTransaction(async (client) => {
    const owner = (await getProfileStates([ownerUserId], client)).get(ownerUserId);
    if (!owner?.isActive) return { kind: 'owner_unavailable' };
    return { kind: 'created', ...(await createGroupInTx(client, group, ownerUserId, admin)) };
  });
}

// ── Reading ────────────────────────────────────────────────────────────────────

interface AdminGroupRow extends GroupDetailRow {
  is_active: boolean;
  meta_description: string | null;
  owner_id: string | null;
  owner_name: string | null;
  owner_email: string | null;
  created_by: string | null;
  updated_at: Date;
  total?: string;
}

const ADMIN_GROUP_SELECT = `SELECT ${GROUP_DETAIL_COLUMNS}, NULL AS my_status, NULL AS my_role,
       g.is_active, g.meta_description, g.created_by, g.updated_at,
       o.user_id AS owner_id, o.name AS owner_name, o.email AS owner_email`;
const ADMIN_GROUP_FROM = `FROM groups g
     ${GROUP_JOIN}
     LEFT JOIN group_members og ON og.group_id = g.id AND og.role = 'owner'
     LEFT JOIN profiles o ON o.user_id = og.user_id`;

export const toAdminGroup = (row: AdminGroupRow): AdminGroup => ({
  ...toGroupDetail(row),
  isActive: row.is_active,
  metaDescription: row.meta_description,
  owner: row.owner_id ? { userId: row.owner_id, name: row.owner_name ?? '', email: row.owner_email ?? '' } : null,
  createdBy: row.created_by,
  updatedAt: iso(row.updated_at) as string,
});

export async function getAdminGroup(id: string, db: Queryable = { query }): Promise<AdminGroup | null> {
  const result = await db.query<AdminGroupRow>(`${ADMIN_GROUP_SELECT} ${ADMIN_GROUP_FROM} WHERE g.id = $1`, [id]);
  return result.rows[0] ? toAdminGroup(result.rows[0]) : null;
}

/** Groups for the panel, newest first; `search` matches name or slug (literal, case-insensitive). */
export async function listAdminGroups({
  search,
  status,
  limit,
  offset,
}: {
  search: string;
  status: AdminGroupStatus;
  limit: number;
  offset: number;
}): Promise<PaginatedData<AdminGroup>> {
  const pattern = search ? containsPattern(search) : null;
  const active = status === 'all' ? null : status === 'active';
  const result = await query<AdminGroupRow>(
    `${ADMIN_GROUP_SELECT}, COUNT(*) OVER () AS total
     ${ADMIN_GROUP_FROM}
     WHERE ($1::text IS NULL OR g.name ILIKE $1 OR g.slug ILIKE $1)
       AND ($2::boolean IS NULL OR g.is_active = $2)
     ORDER BY g.created_at DESC, g.id
     LIMIT $3 OFFSET $4`,
    [pattern, active, limit, offset]
  );
  return {
    items: result.rows.map(toAdminGroup),
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    limit,
    offset,
  };
}

// ── Editing ────────────────────────────────────────────────────────────────────

export type UpdateGroupOutcome =
  | { kind: 'not_found' }
  | { kind: 'municipality_required' }
  | { kind: 'updated' };

/**
 * Edits the given fields (whitelisted columns) and, when `sports` is present, replaces the
 * group's sports. The slug never changes (stable URLs). `isActive` re-activates or soft-deletes.
 */
export async function updateAdminGroup(
  id: string,
  payload: GroupPayload,
  isActive?: boolean
): Promise<UpdateGroupOutcome> {
  return withTransaction(async (client) => {
    const current = await client.query<{ type: GroupType; municipality_id: string | null }>(
      'SELECT type, municipality_id FROM groups WHERE id = $1 FOR UPDATE',
      [id]
    );
    const row = current.rows[0];
    if (!row) return { kind: 'not_found' };
    const finalType = payload.type ?? row.type;
    const finalTown = payload.municipalityId !== undefined ? payload.municipalityId : row.municipality_id;
    if (finalType === 'local' && !finalTown) return { kind: 'municipality_required' };

    const sets: string[] = [];
    const values: unknown[] = [id];
    for (const [key, column] of Object.entries(COLUMN_OF) as [keyof typeof COLUMN_OF, string][]) {
      if (payload[key] === undefined) continue;
      values.push(payload[key]);
      sets.push(`${column} = $${values.length}${key === 'sexes' ? '::text[]' : ''}`);
    }
    if (isActive !== undefined) {
      values.push(isActive);
      sets.push(`is_active = $${values.length}`);
    }
    if (sets.length > 0) await client.query(`UPDATE groups SET ${sets.join(', ')} WHERE id = $1`, values);
    if (payload.sports) await replaceGroupSports(client, id, payload.sports);
    return { kind: 'updated' };
  });
}

/** Soft delete. Returns false when the group does not exist. */
export async function deactivateGroup(id: string): Promise<boolean> {
  const result = await query('UPDATE groups SET is_active = false WHERE id = $1', [id]);
  return (result.rowCount ?? 0) > 0;
}

// ── Members (admin override) ───────────────────────────────────────────────────

interface AdminMemberRow {
  user_id: string;
  name: string;
  email: string;
  role: GroupRole;
  status: GroupMemberStatus;
  is_active: boolean;
  joined_at: Date;
  requested_at: Date | null;
  total: string;
}

/** Every member (no block filter: moderation sees everyone), owner/admins first, then by name. */
export async function listAdminGroupMembers(
  groupId: string,
  { search, status, limit, offset }: { search: string; status: GroupMemberStatus | null; limit: number; offset: number }
): Promise<PaginatedData<AdminGroupMember>> {
  const pattern = search ? containsPattern(search) : null;
  const result = await query<AdminMemberRow>(
    `SELECT p.user_id, p.name, p.email, gm.role, gm.status, p.is_active, gm.joined_at, gm.requested_at,
            COUNT(*) OVER () AS total
     FROM group_members gm
     JOIN profiles p ON p.user_id = gm.user_id
     WHERE gm.group_id = $1
       AND ($2::text IS NULL OR gm.status = $2)
       AND ($3::text IS NULL OR p.name ILIKE $3 OR p.email ILIKE $3)
     ORDER BY CASE gm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, p.name, p.user_id
     LIMIT $4 OFFSET $5`,
    [groupId, status, pattern, limit, offset]
  );
  return {
    items: result.rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      email: r.email,
      role: r.role,
      status: r.status,
      isActive: r.is_active,
      joinedAt: iso(r.joined_at) as string,
      requestedAt: iso(r.requested_at),
    })),
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    limit,
    offset,
  };
}

export type SetRoleOutcome =
  | { kind: 'not_found' }
  | { kind: 'user_unavailable' }
  | { kind: 'owner_required' }
  | { kind: 'done'; changed: boolean; previousOwner: string | null };

/**
 * Admin override: sets `userId`'s role, adding them as an active member if needed (a pending
 * request becomes active). `owner` transfers ownership: the current owner becomes admin, in the
 * same transaction. The current owner cannot be demoted directly (set another owner instead).
 */
export async function setMemberRole(groupId: string, userId: string, role: GroupRole, admin: string): Promise<SetRoleOutcome> {
  return withTransaction(async (client) => {
    const group = await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
    if (!group.rows[0]) return { kind: 'not_found' };
    const profile = (await getProfileStates([userId], client)).get(userId);
    if (!profile?.isActive) return { kind: 'user_unavailable' };

    const current = await client.query<{ user_id: string; role: GroupRole; status: GroupMemberStatus }>(
      `SELECT user_id, role, status FROM group_members
       WHERE group_id = $1 AND (user_id = $2 OR role = 'owner')`,
      [groupId, userId]
    );
    const target = current.rows.find((r) => r.user_id === userId) ?? null;
    const owner = current.rows.find((r) => r.role === 'owner') ?? null;

    if (target && target.role === role && target.status === 'active') {
      return { kind: 'done', changed: false, previousOwner: null };
    }
    if (role !== 'owner' && owner?.user_id === userId) return { kind: 'owner_required' };

    let previousOwner: string | null = null;
    if (role === 'owner' && owner && owner.user_id !== userId) {
      await client.query(`UPDATE group_members SET role = 'admin' WHERE group_id = $1 AND user_id = $2`, [
        groupId,
        owner.user_id,
      ]);
      previousOwner = owner.user_id;
    }
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role, status, approved_by)
       VALUES ($1, $2, $3, 'active', $4)
       ON CONFLICT (group_id, user_id) DO UPDATE SET role = EXCLUDED.role, status = 'active',
         approved_by = COALESCE(group_members.approved_by, EXCLUDED.approved_by),
         joined_at = CASE WHEN group_members.status = 'pending' THEN NOW() ELSE group_members.joined_at END`,
      [groupId, userId, role, admin]
    );
    await refreshMemberCount(client, groupId);
    await syncGroupChatMembers(client, groupId, [userId, previousOwner]);
    return { kind: 'done', changed: true, previousOwner };
  });
}

/** Whether the group exists (any state). */
export async function groupExists(id: string): Promise<boolean> {
  const result = await query('SELECT 1 FROM groups WHERE id = $1', [id]);
  return (result.rowCount ?? result.rows.length) > 0;
}
