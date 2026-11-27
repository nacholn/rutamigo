import { isGroupInvitationAction } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { readId } from '@/lib/group-api';
import { cancelInvitation, respondToInvitation } from '@/lib/group-invitations';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

const invalidInvitationId = () => fail('Invalid invitation id', 400, { field: 'id' });
const notFound = () => fail('Invitation not found', 404, { reason: 'invitation_not_found' });

/**
 * PATCH /api/private/group-invitations/:id { action: 'accept' | 'decline' } — the invitee
 * answers. Accept → active member (whatever the join policy) in the same transaction.
 * 200 `{ id, status, respondedAt }` (also for a repeated answer) · 404 not mine / missing ·
 * 409 { reason: 'not_pending', status }.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidInvitationId();
    const body = await readJson(request);
    if (!body || !isGroupInvitationAction(body.action)) return fail('Invalid action', 400, { field: 'action' });

    const outcome = await respondToInvitation(request.userId!, id, body.action);
    switch (outcome.kind) {
      case 'not_found':
        return notFound();
      case 'not_pending':
        return fail('Invitation already answered', 409, { reason: 'not_pending', status: outcome.status });
      case 'done':
        return ok({ id, status: outcome.status, respondedAt: outcome.respondedAt });
    }
  } catch (error) {
    console.error('[GroupInvitations] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/group-invitations/:id — the inviter or an owner / admin cancels it.
 * 200 `{ id, cancelled }` (idempotent) · 403 not_allowed (a plain member) · 404 · 409 not_pending.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidInvitationId();

    const outcome = await cancelInvitation(request.userId!, id);
    switch (outcome.kind) {
      case 'not_found':
        return notFound();
      case 'forbidden':
        return fail('Not allowed', 403, { reason: 'not_allowed' });
      case 'not_pending':
        return fail('Invitation already answered', 409, { reason: 'not_pending', status: outcome.status });
      case 'done':
        return ok({ id, cancelled: outcome.cancelled });
    }
  } catch (error) {
    console.error('[GroupInvitations] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
