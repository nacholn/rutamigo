import { isGroupMemberAction } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { manageMember, removeMember } from '@/lib/group-members';
import { withAuth } from '@/lib/middleware/withAuth';
import { notify } from '@/lib/notifications';
import { invalidUserId } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

const selfError = () => fail('Not allowed on yourself', 400, { reason: 'self' });
const forbidden = (reason: string) => fail('Not allowed', 403, { reason });

/**
 * PATCH /api/private/groups/:id/members/:userId { action } —
 * approve | reject (owner / admins, pending requests) · promote | demote | transfer_ownership
 * (owner only; transfer makes me admin and them owner in one transaction).
 * 200 `{ groupId, member: { userId, role, status } | null, changed }` (member null after reject)
 * 400 field action / self · 403 not_group_manager | not_group_owner | not_allowed ·
 * 404 group_not_found | member_not_found · 409 not_pending | not_active | is_owner.
 * Notifies `group_join_approved` (approve) and `group_role_changed` (promote, demote, transfer).
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();
    const target = readId(params.userId);
    if (!target) return invalidUserId();
    const body = await readJson(request);
    if (!body || !isGroupMemberAction(body.action)) return fail('Invalid action', 400, { field: 'action' });
    const action = body.action;
    const actor = request.userId!;

    const outcome = await manageMember(actor, groupId, target, action);
    switch (outcome.kind) {
      case 'not_found':
        return groupNotFound();
      case 'self':
        return selfError();
      case 'member_not_found':
        return fail('Member not found', 404, { reason: 'member_not_found' });
      case 'forbidden':
        return forbidden(outcome.reason);
      case 'conflict':
        return fail('Not possible in the current state', 409, { reason: outcome.reason });
      case 'done': {
        const { group, member } = outcome;
        if (outcome.changed && member && action !== 'reject') {
          const data = { groupId: group.id, groupSlug: group.slug, groupName: group.name };
          await notify({
            userId: target,
            type: action === 'approve' ? 'group_join_approved' : 'group_role_changed',
            actorId: actor,
            relatedType: 'group',
            relatedId: group.id,
            actionUrl: `/private/groups/${group.slug}`,
            data: action === 'approve' ? data : { ...data, role: member.role },
          });
        }
        return ok({ groupId, member, changed: outcome.changed });
      }
    }
  } catch (error) {
    console.error('[GroupMembers] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/groups/:id/members/:userId — remove someone (owner: admins and members;
 * admins: members only; nobody removes the owner; a pending request counts as rejected).
 * Idempotent: `{ groupId, userId, removed }`. Silent (no notification).
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();
    const target = readId(params.userId);
    if (!target) return invalidUserId();

    const outcome = await removeMember(request.userId!, groupId, target);
    switch (outcome.kind) {
      case 'not_found':
        return groupNotFound();
      case 'self':
        return selfError();
      case 'forbidden':
        return forbidden(outcome.reason);
      case 'done':
        return ok({ groupId, userId: target, removed: outcome.removed });
    }
  } catch (error) {
    console.error('[GroupMembers] DELETE member error:', error);
    return fail('Internal server error', 500);
  }
});
