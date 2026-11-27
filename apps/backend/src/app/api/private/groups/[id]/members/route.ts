import { GROUP_MEMBER_STATUSES, isGroupManager, type GroupMemberStatus } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { joinGroup, leaveGroup } from '@/lib/group-members';
import { activeRole, getGroupAccess, listGroupMembers } from '@/lib/groups';
import { withAuth } from '@/lib/middleware/withAuth';
import { notify } from '@/lib/notifications';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor, noProfile } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

const isStatus = (v: string): v is GroupMemberStatus => (GROUP_MEMBER_STATUSES as readonly string[]).includes(v);

/**
 * GET /api/private/groups/:id/members?status=active|pending&cursor=&limit= — members,
 * block-filtered. Active (default): owner, admins, then by name. Pending (join requests,
 * oldest first): owner / admins only (403 not_group_manager).
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();
    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get('status') || 'active';
    if (!isStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const page = parseCursorParams(searchParams, { kind: status === 'pending' ? 'timestamp' : 'text' });
    if (!page) return invalidCursor();

    const viewer = request.userId!;
    const access = await getGroupAccess(viewer, groupId);
    if (!access || !access.visible) return groupNotFound();
    if (status === 'pending' && !isGroupManager(activeRole(access))) {
      return fail('Only the group owner or admins', 403, { reason: 'not_group_manager' });
    }
    return ok(await listGroupMembers(viewer, groupId, status, page));
  } catch (error) {
    console.error('[GroupMembers] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/groups/:id/members — join. Open group → 201 active; approval group →
 * 201 pending (owner / admins notified `group_join_request`); a pending invitation is accepted
 * (201 active). Already a member or pending → 200 with the same membership (idempotent).
 * Response: `{ groupId, membership: { status, role } }`. 404 private / missing groups.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();
    const viewer = request.userId!;

    const outcome = await joinGroup(viewer, groupId);
    switch (outcome.kind) {
      case 'no_profile':
        return noProfile();
      case 'not_found':
        return groupNotFound();
      case 'existing':
        return ok({ groupId, membership: outcome.membership });
      case 'joined':
        return ok({ groupId, membership: outcome.membership }, 201);
      case 'requested': {
        const { group } = outcome;
        for (const userId of outcome.notify) {
          await notify({
            userId,
            type: 'group_join_request',
            actorId: viewer,
            relatedType: 'group',
            relatedId: group.id,
            actionUrl: `/private/groups/${group.slug}?tab=requests`,
            data: { groupId: group.id, groupSlug: group.slug, groupName: group.name },
          });
        }
        return ok({ groupId, membership: outcome.membership }, 201);
      }
    }
  } catch (error) {
    console.error('[GroupMembers] POST error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/groups/:id/members — leave (or cancel my pending request). Idempotent:
 * `{ groupId, left: boolean }`. The owner gets 409 owner_must_transfer (other members exist:
 * transfer first) or 409 owner_cannot_leave (only member: platform admins handle the group).
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();

    const outcome = await leaveGroup(request.userId!, groupId);
    switch (outcome.kind) {
      case 'not_found':
        return groupNotFound();
      case 'owner_must_transfer':
        return fail('Transfer the ownership before leaving', 409, { reason: 'owner_must_transfer' });
      case 'owner_cannot_leave':
        return fail('The owner cannot leave the group', 409, { reason: 'owner_cannot_leave' });
      case 'done':
        return ok({ groupId, left: outcome.left });
    }
  } catch (error) {
    console.error('[GroupMembers] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
