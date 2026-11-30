import {
  canManageMember,
  isGroupManager,
  type GroupMemberAction,
  type GroupMemberStatus,
  type GroupMembership,
  type GroupRole,
} from '@rutamigo/config';
import { withTransaction, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { syncGroupChatMembers } from './chat-membership';
import { activeRole, getGroupAccess, refreshMemberCount, type GroupAccess } from './groups';
import { getProfileStates } from './users';

/**
 * Membership changes. Every write runs in a transaction that first locks the group row
 * (`getGroupAccess(..., { forUpdate: true })`), so concurrent joins, approvals and ownership
 * transfers are serialised and member_count is recomputed consistently.
 */

export interface GroupRef {
  id: string;
  slug: string;
  name: string;
}

const ref = (a: GroupAccess): GroupRef => ({ id: a.id, slug: a.slug, name: a.name });

async function getMember(
  db: Queryable,
  groupId: string,
  userId: string
): Promise<{ role: GroupRole; status: GroupMemberStatus } | null> {
  const result = await db.query<{ role: GroupRole; status: GroupMemberStatus }>(
    'SELECT role, status FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return result.rows[0] ?? null;
}

/** Deletes the join-request notifications a pending requester caused (cancelled / rejected). */
async function deleteJoinRequestNotifications(db: Queryable, groupId: string, requester: string) {
  await db.query(
    `DELETE FROM notifications
     WHERE type = 'group_join_request' AND related_type = 'group' AND related_id = $1 AND actor_id = $2`,
    [groupId, requester]
  );
}

// ── Join ───────────────────────────────────────────────────────────────────────

export type JoinOutcome =
  | { kind: 'no_profile' }
  | { kind: 'not_found' }
  | { kind: 'existing'; membership: GroupMembership; group: GroupRef }
  | { kind: 'joined'; membership: GroupMembership; group: GroupRef; viaInvitation: string | null }
  | { kind: 'requested'; membership: GroupMembership; group: GroupRef; notify: string[] };

/**
 * viewer joins. Idempotent (an existing membership comes back as is). A pending invitation is
 * accepted (active, whatever the join policy). Otherwise: private group → not found; open →
 * active; approval → pending, and the owner and admins get `group_join_request` — except an
 * owner/admin blocked either way with the requester, who is simply not notified (the others
 * still are; the request itself is allowed).
 */
export async function joinGroup(viewer: string, groupId: string): Promise<JoinOutcome> {
  return withTransaction(async (client) => {
    const profile = (await getProfileStates([viewer], client)).get(viewer);
    if (!profile) return { kind: 'no_profile' };

    const access = await getGroupAccess(viewer, groupId, client, { forUpdate: true });
    if (!access || !access.visible) return { kind: 'not_found' };
    const group = ref(access);

    if (access.myStatus && access.myRole) {
      return { kind: 'existing', membership: { status: access.myStatus, role: access.myRole }, group };
    }

    if (access.pendingInvitationId) {
      await client.query(
        `UPDATE group_invitations SET status = 'accepted', responded_at = NOW() WHERE id = $1`,
        [access.pendingInvitationId]
      );
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`,
        [groupId, viewer]
      );
      await refreshMemberCount(client, groupId);
      await syncGroupChatMembers(client, groupId, [viewer]);
      return {
        kind: 'joined',
        membership: { status: 'active', role: 'member' },
        group,
        viaInvitation: access.pendingInvitationId,
      };
    }

    if (access.visibility === 'private') return { kind: 'not_found' };

    if (access.joinPolicy === 'open') {
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`,
        [groupId, viewer]
      );
      await refreshMemberCount(client, groupId);
      await syncGroupChatMembers(client, groupId, [viewer]);
      return { kind: 'joined', membership: { status: 'active', role: 'member' }, group, viaInvitation: null };
    }

    await client.query(
      `INSERT INTO group_members (group_id, user_id, role, status, requested_at)
       VALUES ($1, $2, 'member', 'pending', NOW())`,
      [groupId, viewer]
    );
    const managers = await client.query<{ user_id: string }>(
      `SELECT gm.user_id FROM group_members gm
       WHERE gm.group_id = $1 AND gm.status = 'active' AND gm.role IN ('owner', 'admin')
         AND ${blockedEitherWaySql('$2', 'gm.user_id')}`,
      [groupId, viewer]
    );
    return {
      kind: 'requested',
      membership: { status: 'pending', role: 'member' },
      group,
      notify: managers.rows.map((r) => r.user_id),
    };
  });
}

// ── Leave ──────────────────────────────────────────────────────────────────────

export type LeaveOutcome =
  | { kind: 'not_found' }
  | { kind: 'owner_must_transfer' }
  | { kind: 'owner_cannot_leave' }
  | { kind: 'done'; left: boolean; wasPending: boolean };

/**
 * viewer leaves (or cancels a pending request). Idempotent. The owner cannot leave: with
 * other active members they must transfer ownership first (owner_must_transfer); as the only
 * member they cannot leave either (owner_cannot_leave) — the group stays and platform admins
 * decide what to do with it.
 */
export async function leaveGroup(viewer: string, groupId: string): Promise<LeaveOutcome> {
  return withTransaction(async (client) => {
    const access = await getGroupAccess(viewer, groupId, client, { forUpdate: true });
    if (!access) return { kind: 'not_found' };
    if (!access.myStatus) {
      return access.visible ? { kind: 'done', left: false, wasPending: false } : { kind: 'not_found' };
    }

    if (access.myRole === 'owner') {
      const others = await client.query<{ count: string }>(
        `SELECT COUNT(*) AS count FROM group_members
         WHERE group_id = $1 AND status = 'active' AND user_id <> $2`,
        [groupId, viewer]
      );
      return Number(others.rows[0]?.count ?? 0) > 0
        ? { kind: 'owner_must_transfer' }
        : { kind: 'owner_cannot_leave' };
    }

    await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, viewer]);
    const wasPending = access.myStatus === 'pending';
    if (wasPending) await deleteJoinRequestNotifications(client, groupId, viewer);
    else {
      await refreshMemberCount(client, groupId);
      await syncGroupChatMembers(client, groupId, [viewer]);
    }
    return { kind: 'done', left: true, wasPending };
  });
}

// ── Manage (approve, reject, promote, demote, transfer) ────────────────────────

export type ManageOutcome =
  | { kind: 'not_found' }
  | { kind: 'self' }
  | { kind: 'member_not_found' }
  | { kind: 'forbidden'; reason: 'not_group_manager' | 'not_group_owner' | 'not_allowed' }
  | { kind: 'conflict'; reason: 'not_pending' | 'not_active' | 'is_owner' }
  | {
      kind: 'done';
      group: GroupRef;
      member: { userId: string; role: GroupRole; status: GroupMemberStatus } | null;
      /** false for idempotent repeats (nothing changed, nobody is notified). */
      changed: boolean;
    };

const OWNER_ONLY: GroupMemberAction[] = ['promote', 'demote', 'transfer_ownership'];

/**
 * An owner / admin acts on `target`. Role rules come from `canManageMember` (@rutamigo/config).
 * Moderation ignores blocks: a requester who blocked an admin can still be approved or rejected
 * by that admin (who just does not see them in lists; other admins do).
 */
export async function manageMember(
  actor: string,
  groupId: string,
  target: string,
  action: GroupMemberAction
): Promise<ManageOutcome> {
  return withTransaction(async (client) => {
    const access = await getGroupAccess(actor, groupId, client, { forUpdate: true });
    if (!access || !access.visible) return { kind: 'not_found' };
    const role = activeRole(access);
    if (!isGroupManager(role)) return { kind: 'forbidden', reason: 'not_group_manager' };
    if (OWNER_ONLY.includes(action) && role !== 'owner') return { kind: 'forbidden', reason: 'not_group_owner' };
    if (target === actor) return { kind: 'self' };

    const member = await getMember(client, groupId, target);
    if (!member) return { kind: 'member_not_found' };
    const group = ref(access);
    const same = (changed = false) =>
      ({ kind: 'done', group, member: { userId: target, ...member }, changed }) as const;

    switch (action) {
      case 'approve': {
        if (member.status === 'active') return same();
        await client.query(
          `UPDATE group_members SET status = 'active', joined_at = NOW(), approved_by = $3
           WHERE group_id = $1 AND user_id = $2`,
          [groupId, target, actor]
        );
        await refreshMemberCount(client, groupId);
        await syncGroupChatMembers(client, groupId, [target]);
        return { kind: 'done', group, member: { userId: target, role: 'member', status: 'active' }, changed: true };
      }
      case 'reject': {
        if (member.status !== 'pending') return { kind: 'conflict', reason: 'not_pending' };
        await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, target]);
        await deleteJoinRequestNotifications(client, groupId, target);
        return { kind: 'done', group, member: null, changed: true };
      }
      case 'promote':
      case 'demote': {
        if (member.status !== 'active') return { kind: 'conflict', reason: 'not_active' };
        if (member.role === 'owner') return { kind: 'conflict', reason: 'is_owner' };
        const newRole: GroupRole = action === 'promote' ? 'admin' : 'member';
        if (member.role === newRole) return same();
        if (!canManageMember(role, member, action)) return { kind: 'forbidden', reason: 'not_allowed' };
        await client.query('UPDATE group_members SET role = $3 WHERE group_id = $1 AND user_id = $2', [
          groupId,
          target,
          newRole,
        ]);
        // Managers are members of the group's meetup chats.
        await syncGroupChatMembers(client, groupId, [target]);
        return { kind: 'done', group, member: { userId: target, role: newRole, status: 'active' }, changed: true };
      }
      case 'transfer_ownership': {
        if (member.status !== 'active') return { kind: 'conflict', reason: 'not_active' };
        if (!canManageMember(role, member, action)) return { kind: 'forbidden', reason: 'not_allowed' };
        // Old owner first: the partial unique index allows only one owner at any moment.
        await client.query(
          `UPDATE group_members SET role = 'admin' WHERE group_id = $1 AND user_id = $2 AND role = 'owner'`,
          [groupId, actor]
        );
        await client.query(`UPDATE group_members SET role = 'owner' WHERE group_id = $1 AND user_id = $2`, [
          groupId,
          target,
        ]);
        await syncGroupChatMembers(client, groupId, [actor, target]);
        return { kind: 'done', group, member: { userId: target, role: 'owner', status: 'active' }, changed: true };
      }
    }
  });
}

// ── Remove ─────────────────────────────────────────────────────────────────────

export type RemoveOutcome =
  | { kind: 'not_found' }
  | { kind: 'self' }
  | { kind: 'forbidden'; reason: 'not_group_manager' | 'not_allowed' }
  | { kind: 'done'; removed: boolean };

/**
 * An owner / admin removes someone (a pending requester counts as a rejection). Admins remove
 * members only; the owner removes admins and members; nobody removes the owner. Idempotent.
 */
export async function removeMember(actor: string, groupId: string, target: string): Promise<RemoveOutcome> {
  return withTransaction(async (client) => {
    const access = await getGroupAccess(actor, groupId, client, { forUpdate: true });
    if (!access || !access.visible) return { kind: 'not_found' };
    const role = activeRole(access);
    if (!isGroupManager(role)) return { kind: 'forbidden', reason: 'not_group_manager' };
    if (target === actor) return { kind: 'self' };

    const member = await getMember(client, groupId, target);
    if (!member) return { kind: 'done', removed: false };
    if (!canManageMember(role, member, 'remove')) return { kind: 'forbidden', reason: 'not_allowed' };

    await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, target]);
    if (member.status === 'pending') await deleteJoinRequestNotifications(client, groupId, target);
    else {
      await refreshMemberCount(client, groupId);
      await syncGroupChatMembers(client, groupId, [target]);
    }
    return { kind: 'done', removed: true };
  });
}
