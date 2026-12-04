import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidUserId, notAvailable } from '@/lib/social-api';
import { getUserOverview } from '@/lib/user-overview';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/users/:userId/overview — public profile plus my relationship with them.
 * 404 user_not_available when they do not exist, are inactive or deleted, or blocked me. If I
 * blocked them, only the minimal profile (no bio, sports or counts) with relationship
 * blocked_by_me. Privacy (docs/features/FEATURE_PRIVACY.md): a friends-only profile seen by a
 * non-friend comes back `restricted: true` (name, avatar, town and sports only); `activity`
 * (meetups they go to) is null unless their activity_visibility lets me see it.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    if (!isUuid(params.userId)) return invalidUserId();
    const overview = await getUserOverview(request.userId!, params.userId.toLowerCase());
    return overview ? ok(overview) : notAvailable();
  } catch (error) {
    console.error('[Users] overview GET error:', error);
    return fail('Internal server error', 500);
  }
});
