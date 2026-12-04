import { FRIEND_REQUEST_DIRECTIONS, type FriendRequestDirection } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { getFriendRequestItem, listFriendRequests, sendFriendRequest } from '@/lib/friends';
import { withAuth } from '@/lib/middleware/withAuth';
import { notify } from '@/lib/notifications';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor, invalidUserId, noProfile, notAvailable, readUserId } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

const isDirection = (value: unknown): value is FriendRequestDirection =>
  FRIEND_REQUEST_DIRECTIONS.includes(value as FriendRequestDirection);

/**
 * GET /api/private/friend-requests?direction=received|sent&cursor=&limit= — pending requests,
 * newest first, with the other person's public summary. Default direction: received.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const direction = searchParams.get('direction') ?? 'received';
    if (!isDirection(direction)) {
      return fail('Invalid direction', 400, { field: 'direction' });
    }
    const page = parseCursorParams(searchParams);
    if (!page) return invalidCursor();

    return ok(await listFriendRequests(request.userId!, direction, page));
  } catch (error) {
    console.error('[FriendRequests] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/friend-requests { userId } — sends a request.
 * 201 new (status pending) · 201 crossed request auto-accepted (status accepted)
 * 200 already pending (same request back) · 400 self · 404 user_not_available (missing,
 * inactive, deleted or blocked either way) · 403 friend_requests_closed (their
 * friend_requests_from is `nobody`, or `shared_groups` and we share no active group) ·
 * 409 already_friends · 429 friend_request_cooldown.
 */
export const POST = withAuth(async (request) => {
  try {
    const target = readUserId(await readJson(request));
    if (!target) return invalidUserId();
    const viewer = request.userId!;
    if (target === viewer) return fail('You cannot add yourself', 400, { reason: 'self' });

    const outcome = await sendFriendRequest(viewer, target);
    switch (outcome.kind) {
      case 'no_profile':
        return noProfile();
      case 'unavailable':
        return notAvailable();
      case 'already_friends':
        return fail('Already friends', 409, { reason: 'already_friends' });
      case 'closed':
        return fail('This person does not accept friend requests from you', 403, {
          reason: 'friend_requests_closed',
        });
      case 'cooldown':
        return fail('Too soon to ask again', 429, {
          reason: 'friend_request_cooldown',
          retryAfter: outcome.retryAfter,
        });
      case 'existing':
        return ok(await getFriendRequestItem(viewer, outcome.requestId));
      case 'created':
        await notify({
          userId: target,
          type: 'friend_request',
          actorId: viewer,
          relatedType: 'friend_request',
          relatedId: outcome.requestId,
          actionUrl: '/private/contacts?tab=requests',
        });
        return ok(await getFriendRequestItem(viewer, outcome.requestId), 201);
      case 'auto_accepted':
        await notify({
          userId: target,
          type: 'friend_accepted',
          actorId: viewer,
          relatedType: 'friend_request',
          relatedId: outcome.requestId,
          actionUrl: `/private/users/${viewer}`,
        });
        return ok(await getFriendRequestItem(viewer, outcome.requestId), 201);
    }
  } catch (error) {
    console.error('[FriendRequests] POST error:', error);
    return fail('Internal server error', 500);
  }
});
