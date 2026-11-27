import { fail, ok } from '@/lib/api-response';
import { countReceivedRequests } from '@/lib/friends';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/** GET /api/private/friend-requests/count — `{ received }`: pending requests waiting for me. */
export const GET = withAuth(async (request) => {
  try {
    return ok({ received: await countReceivedRequests(request.userId!) });
  } catch (error) {
    console.error('[FriendRequests] count GET error:', error);
    return fail('Internal server error', 500);
  }
});
