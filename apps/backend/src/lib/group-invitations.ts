import {
  isGroupManager,
  type CursorPage,
  type GroupInvitation,
  type GroupInvitationAction,
  type GroupInvitationStatus,
  type GroupType,
} from '@rutamigo/config';
import { syncGroupChatMembers } from './chat-membership';
import { query, withTransaction } from './db';
import { blockedEitherWaySql, isBlockedEitherWay } from './blocks';
import { activeRole, getGroupAccess, refreshMemberCount } from './groups';
import type { GroupRef } from './group-members';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import { getProfileStates, iso, toUserSummary, type UserSummaryRow } from './users';

/**
 * Group invitations: an owner / admin invites a person; the invitee accepts (active member,
 * whatever the join policy) or declines; the inviter or any owner / admin cancels. At most one
 * pending invitation per (group, invitee). Blocks either way between inviter and invitee make
 * the invitee "not available", and lists never show anyone blocked with the viewer.
 */

// ── Reading ────────────────────────────────────────────────────────────────────

/** Person columns with a prefix (`inv_` / `ine_`), so one row carries inviter and invitee. */
const personColumns = (alias: string, prefix: string, mAlias: string) =>
  `${alias}.user_id AS ${prefix}user_id, ${alias}.name AS ${prefix}name,
   ${alias}.avatar_path_base AS ${prefix}avatar_path_base,
   ${alias}.municipality_id AS ${prefix}municipality_id, ${mAlias}.name AS ${prefix}municipality_name,
   ${mAlias}.province_name AS ${prefix}province_name,
   (SELECT ps.sport FROM profile_sports ps WHERE ps.user_id = ${alias}.user_id
    ORDER BY ps.is_primary DESC, ps.sport LIMIT 1) AS ${prefix}primary_sport`;

const INVITATION_SELECT = `SELECT gi.id, gi.status, gi.created_at, gi.responded_at,
       ${cursorTimestampSql('gi.created_at')} AS cursor_k,
       g.id AS group_id, g.slug AS group_slug, g.name AS group_name, g.type AS group_type,
       g.main_image_path_base AS group_image, g.member_count AS group_member_count,
       ${personColumns('inv', 'inv_', 'invm')},
       ${personColumns('ine', 'ine_', 'inem')}
     FROM group_invitations gi
     JOIN groups g ON g.id = gi.group_id
     LEFT JOIN profiles inv ON inv.user_id = gi.inviter_id AND inv.is_active
     LEFT JOIN municipalities invm ON invm.id = inv.municipality_id
     LEFT JOIN profiles ine ON ine.user_id = gi.invitee_id AND ine.is_active
     LEFT JOIN municipalities inem ON inem.id = ine.municipality_id`;

type InvitationRow = {
  id: string;
  status: GroupInvitationStatus;
  created_at: Date;
  responded_at: Date | null;
  cursor_k: string;
  group_id: string;
  group_slug: string;
  group_name: string;
  group_type: GroupType;
  group_image: string | null;
  group_member_count: number;
} & Record<string, unknown>;

function person(row: InvitationRow, prefix: 'inv_' | 'ine_') {
  if (!row[`${prefix}user_id`]) return null;
  const pick = (k: keyof UserSummaryRow) => row[`${prefix}${k}`];
  return toUserSummary({
    user_id: pick('user_id'),
    name: pick('name'),
    avatar_path_base: pick('avatar_path_base'),
    municipality_id: pick('municipality_id'),
    municipality_name: pick('municipality_name'),
    province_name: pick('province_name'),
    primary_sport: pick('primary_sport'),
  } as UserSummaryRow);
}

export const toGroupInvitation = (row: InvitationRow): GroupInvitation => ({
  id: row.id,
  status: row.status,
  createdAt: iso(row.created_at) as string,
  respondedAt: iso(row.responded_at),
  group: {
    id: row.group_id,
    slug: row.group_slug,
    name: row.group_name,
    type: row.group_type,
    mainImagePathBase: row.group_image,
    memberCount: Number(row.group_member_count),
  },
  inviter: person(row, 'inv_'),
  invitee: person(row, 'ine_'),
});

export async function getGroupInvitation(id: string): Promise<GroupInvitation | null> {
  const result = await query<InvitationRow>(`${INVITATION_SELECT} WHERE gi.id = $1`, [id]);
  return result.rows[0] ? toGroupInvitation(result.rows[0]) : null;
}

/** Pending invitations I received, newest first; hides inactive groups and blocked inviters. */
export async function listMyInvitations(
  viewer: string,
  { limit, cursor }: CursorParams
): Promise<CursorPage<GroupInvitation>> {
  const result = await query<InvitationRow>(
    `${INVITATION_SELECT}
     WHERE gi.invitee_id = $1 AND gi.status = 'pending' AND g.is_active
       AND (gi.inviter_id IS NULL OR ${blockedEitherWaySql('$1', 'gi.inviter_id')})
       AND ($2::timestamptz IS NULL OR (gi.created_at, gi.id) < ($2::timestamptz, $3::uuid))
     ORDER BY gi.created_at DESC, gi.id DESC
     LIMIT $4`,
    [viewer, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(result.rows, limit, toGroupInvitation, (row) => ({ k: row.cursor_k, id: row.id }));
}

/** Pending invitations of a group (owner / admins), newest first, invitees blocked with me hidden. */
export async function listGroupInvitations(
  viewer: string,
  groupId: string,
  { limit, cursor }: CursorParams
): Promise<CursorPage<GroupInvitation>> {
  const result = await query<InvitationRow>(
    `${INVITATION_SELECT}
     WHERE gi.group_id = $2 AND gi.status = 'pending' AND ine.user_id IS NOT NULL
       AND ${blockedEitherWaySql('$1', 'gi.invitee_id')}
       AND ($3::timestamptz IS NULL OR (gi.created_at, gi.id) < ($3::timestamptz, $4::uuid))
     ORDER BY gi.created_at DESC, gi.id DESC
     LIMIT $5`,
    [viewer, groupId, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(result.rows, limit, toGroupInvitation, (row) => ({ k: row.cursor_k, id: row.id }));
}

/** Whether `viewer` may list the group's invitations: 'ok' | 'not_found' | 'forbidden'. */
export async function canListGroupInvitations(viewer: string, groupId: string) {
  const access = await getGroupAccess(viewer, groupId);
  if (!access || !access.visible) return 'not_found' as const;
  return isGroupManager(activeRole(access)) ? ('ok' as const) : ('forbidden' as const);
}

// ── Inviting ───────────────────────────────────────────────────────────────────

export type InviteOutcome =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'unavailable' }
  | { kind: 'already_member' }
  | { kind: 'join_request_pending' }
  | { kind: 'existing'; invitationId: string }
  | { kind: 'created'; invitationId: string; group: GroupRef };

/**
 * An owner / admin invites `invitee`. Idempotent (an existing pending invitation comes back).
 * Not available (404) when the invitee does not exist, is inactive or either blocked the other.
 * Someone with a pending join request is not invited: approve the request instead (409).
 */
export async function inviteToGroup(actor: string, groupId: string, invitee: string): Promise<InviteOutcome> {
  return withTransaction(async (client) => {
    const access = await getGroupAccess(actor, groupId, client, { forUpdate: true });
    if (!access || !access.visible) return { kind: 'not_found' };
    if (!isGroupManager(activeRole(access))) return { kind: 'forbidden' };

    const profile = (await getProfileStates([invitee], client)).get(invitee);
    if (!profile?.isActive) return { kind: 'unavailable' };
    if (await isBlockedEitherWay(actor, invitee, client)) return { kind: 'unavailable' };

    const member = await client.query<{ status: string }>(
      'SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, invitee]
    );
    if (member.rows[0]?.status === 'active') return { kind: 'already_member' };
    if (member.rows[0]?.status === 'pending') return { kind: 'join_request_pending' };

    const pending = await client.query<{ id: string }>(
      `SELECT id FROM group_invitations WHERE group_id = $1 AND invitee_id = $2 AND status = 'pending'`,
      [groupId, invitee]
    );
    if (pending.rows[0]) return { kind: 'existing', invitationId: pending.rows[0].id };

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO group_invitations (group_id, inviter_id, invitee_id) VALUES ($1, $2, $3) RETURNING id`,
      [groupId, actor, invitee]
    );
    return {
      kind: 'created',
      invitationId: inserted.rows[0].id,
      group: { id: access.id, slug: access.slug, name: access.name },
    };
  });
}

// ── Answering and cancelling ───────────────────────────────────────────────────

interface LockedInvitation {
  id: string;
  group_id: string;
  inviter_id: string | null;
  invitee_id: string;
  status: GroupInvitationStatus;
  responded_at: Date | null;
  group_active: boolean;
}

const LOCK_INVITATION_SQL = `SELECT gi.id, gi.group_id, gi.inviter_id, gi.invitee_id, gi.status, gi.responded_at,
       g.is_active AS group_active
     FROM group_invitations gi JOIN groups g ON g.id = gi.group_id
     WHERE gi.id = $1
     FOR UPDATE OF gi`;

export type RespondInvitationOutcome =
  | { kind: 'not_found' }
  | { kind: 'not_pending'; status: GroupInvitationStatus }
  | { kind: 'done'; status: 'accepted' | 'declined'; respondedAt: string; changed: boolean };

/**
 * The invitee accepts (→ active member in the same transaction, even in approval groups, and
 * a pending join request becomes active) or declines. Someone else's invitation is 404.
 * Repeating the same answer → 200 without effects; a different one → 409 not_pending.
 */
export async function respondToInvitation(
  viewer: string,
  invitationId: string,
  action: GroupInvitationAction
): Promise<RespondInvitationOutcome> {
  return withTransaction(async (client) => {
    const found = await client.query<LockedInvitation>(LOCK_INVITATION_SQL, [invitationId]);
    const inv = found.rows[0];
    if (!inv || inv.invitee_id !== viewer || !inv.group_active) return { kind: 'not_found' };

    const target = action === 'accept' ? 'accepted' : 'declined';
    if (inv.status !== 'pending') {
      return inv.status === target
        ? { kind: 'done', status: target, respondedAt: iso(inv.responded_at) as string, changed: false }
        : { kind: 'not_pending', status: inv.status };
    }

    if (target === 'accepted') {
      // Locks the group row so member_count stays consistent with concurrent changes.
      await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [inv.group_id]);
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')
         ON CONFLICT (group_id, user_id) DO UPDATE SET status = 'active',
           joined_at = CASE WHEN group_members.status = 'pending' THEN NOW() ELSE group_members.joined_at END`,
        [inv.group_id, viewer]
      );
      await refreshMemberCount(client, inv.group_id);
      await syncGroupChatMembers(client, inv.group_id, [viewer]);
    }
    const updated = await client.query<{ responded_at: Date }>(
      `UPDATE group_invitations SET status = $2, responded_at = NOW() WHERE id = $1 RETURNING responded_at`,
      [invitationId, target]
    );
    return { kind: 'done', status: target, respondedAt: iso(updated.rows[0].responded_at) as string, changed: true };
  });
}

export type CancelInvitationOutcome =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'not_pending'; status: GroupInvitationStatus }
  | { kind: 'done'; cancelled: boolean };

/**
 * The inviter or an owner / admin of the group cancels a pending invitation (kept as
 * `cancelled`; its notification is deleted). Idempotent on an already cancelled one.
 * The invitee and unrelated people get 404 (the invitee declines instead).
 */
export async function cancelInvitation(viewer: string, invitationId: string): Promise<CancelInvitationOutcome> {
  return withTransaction(async (client) => {
    const found = await client.query<LockedInvitation>(LOCK_INVITATION_SQL, [invitationId]);
    const inv = found.rows[0];
    if (!inv) return { kind: 'not_found' };

    const isInviter = inv.inviter_id === viewer;
    let allowed = isInviter;
    if (!allowed) {
      const access = await getGroupAccess(viewer, inv.group_id, client);
      allowed = isGroupManager(activeRole(access));
      if (!allowed && !(access?.visible && access.myStatus)) return { kind: 'not_found' };
    }
    if (!allowed) return { kind: 'forbidden' };

    if (inv.status === 'cancelled') return { kind: 'done', cancelled: false };
    if (inv.status !== 'pending') return { kind: 'not_pending', status: inv.status };

    await client.query(
      `UPDATE group_invitations SET status = 'cancelled', responded_at = NOW() WHERE id = $1`,
      [invitationId]
    );
    await client.query(
      `DELETE FROM notifications
       WHERE type = 'group_invitation' AND related_type = 'group_invitation' AND related_id = $1`,
      [invitationId]
    );
    return { kind: 'done', cancelled: true };
  });
}
