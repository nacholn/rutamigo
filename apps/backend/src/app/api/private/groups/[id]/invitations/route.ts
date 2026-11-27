import { fail, ok, readJson } from '@/lib/api-response';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import {
  canListGroupInvitations,
  getGroupInvitation,
  inviteToGroup,
  listGroupInvitations,
} from '@/lib/group-invitations';
import { withAuth } from '@/lib/middleware/withAuth';
import { notify } from '@/lib/notifications';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor, invalidUserId, notAvailable, readUserId } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

const notManager = () => fail('Only the group owner or admins', 403, { reason: 'not_group_manager' });

/**
 * GET /api/private/groups/:id/invitations?cursor=&limit= — pending invitations of the group
 * (owner / admins), newest first; invitees blocked with me are hidden.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();
    const page = parseCursorParams(request.nextUrl.searchParams);
    if (!page) return invalidCursor();

    const viewer = request.userId!;
    const access = await canListGroupInvitations(viewer, groupId);
    if (access === 'not_found') return groupNotFound();
    if (access === 'forbidden') return notManager();
    return ok(await listGroupInvitations(viewer, groupId, page));
  } catch (error) {
    console.error('[GroupInvitations] group GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/groups/:id/invitations { userId } — owner / admins invite someone.
 * 201 GroupInvitation (invitee notified `group_invitation`) · 200 the existing pending one ·
 * 400 field userId / self · 403 not_group_manager · 404 group_not_found | user_not_available
 * (missing, inactive or blocked either way) · 409 already_member | join_request_pending.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const groupId = readId(params.id);
    if (!groupId) return invalidGroupId();
    const invitee = readUserId(await readJson(request));
    if (!invitee) return invalidUserId();
    const actor = request.userId!;
    if (invitee === actor) return fail('You cannot invite yourself', 400, { reason: 'self' });

    const outcome = await inviteToGroup(actor, groupId, invitee);
    switch (outcome.kind) {
      case 'not_found':
        return groupNotFound();
      case 'forbidden':
        return notManager();
      case 'unavailable':
        return notAvailable();
      case 'already_member':
        return fail('Already a member', 409, { reason: 'already_member' });
      case 'join_request_pending':
        return fail('They already asked to join: approve the request', 409, { reason: 'join_request_pending' });
      case 'existing':
        return ok(await getGroupInvitation(outcome.invitationId));
      case 'created': {
        const { group } = outcome;
        await notify({
          userId: invitee,
          type: 'group_invitation',
          actorId: actor,
          relatedType: 'group_invitation',
          relatedId: outcome.invitationId,
          actionUrl: `/private/groups/${group.slug}`,
          data: { groupId: group.id, groupSlug: group.slug, groupName: group.name, invitationId: outcome.invitationId },
        });
        return ok(await getGroupInvitation(outcome.invitationId), 201);
      }
    }
  } catch (error) {
    console.error('[GroupInvitations] POST error:', error);
    return fail('Internal server error', 500);
  }
});
