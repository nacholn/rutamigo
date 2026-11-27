import { FRIEND_REQUEST_ACTIONS, type FriendRequestAction } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { cancelFriendRequest, respondToFriendRequest } from '@/lib/friends';
import { withAuth } from '@/lib/middleware/withAuth';
import { notify } from '@/lib/notifications';
import { notAvailable } from '@/lib/social-api';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

const invalidRequestId = () => fail('Invalid request id', 400, { field: 'requestId' });
const notFound = () => fail('Friend request not found', 404);

const isAction = (value: unknown): value is FriendRequestAction =>
  FRIEND_REQUEST_ACTIONS.includes(value as FriendRequestAction);

/**
 * PATCH /api/private/friend-requests/:requestId { action: 'accept' | 'reject' } — only the
 * addressee, only while pending. Accepting creates the friendship in the same transaction and
 * notifies the requester (friend_accepted); rejecting is silent. Repeating the same answer
 * returns 200 again; a different answer to an answered request is 409 not_pending.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const requestId = params.requestId;
    if (!isUuid(requestId)) return invalidRequestId();
    const body = await readJson(request);
    if (!body || !isAction(body.action)) return fail('Invalid action', 400, { field: 'action' });

    const viewer = request.userId!;
    const outcome = await respondToFriendRequest(viewer, requestId, body.action);
    switch (outcome.kind) {
      case 'not_found':
        return notFound();
      case 'not_addressee':
        return fail('Only the addressee can answer', 403, { reason: 'not_addressee' });
      case 'not_pending':
        return fail('Request already answered', 409, { reason: 'not_pending', status: outcome.status });
      case 'unavailable':
        return notAvailable();
      case 'done':
        if (outcome.changed && outcome.status === 'accepted') {
          await notify({
            userId: outcome.requesterId,
            type: 'friend_accepted',
            actorId: viewer,
            relatedType: 'friend_request',
            relatedId: requestId,
            actionUrl: `/private/users/${viewer}`,
          });
        }
        return ok({ id: requestId, status: outcome.status, respondedAt: outcome.respondedAt });
    }
  } catch (error) {
    console.error('[FriendRequests] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/friend-requests/:requestId — the requester cancels a pending request.
 * Idempotent: 200 `{ cancelled: false }` when it no longer exists; 409 not_pending if it was
 * already answered.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const requestId = params.requestId;
    if (!isUuid(requestId)) return invalidRequestId();

    const outcome = await cancelFriendRequest(request.userId!, requestId);
    if (outcome === 'not_pending') {
      return fail('Request already answered', 409, { reason: 'not_pending' });
    }
    return ok({ id: requestId, cancelled: outcome === 'cancelled' });
  } catch (error) {
    console.error('[FriendRequests] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
