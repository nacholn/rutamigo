import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { isRankingUserVisible, listRankingBadges } from '@/lib/rankings';
import { invalidUserId, notAvailable } from '@/lib/social-api';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/rankings/badges?userId= (default: me) — podium positions (rank 1-3) of
 * finalized months. 404 user_not_available when the user does not exist, is inactive or either
 * of the two blocked the other.
 */
export const GET = withAuth(async (request) => {
  try {
    const raw = request.nextUrl.searchParams.get('userId');
    if (raw !== null && !isUuid(raw)) return invalidUserId();
    const userId = raw ? raw.toLowerCase() : request.userId!;
    if (!(await isRankingUserVisible(request.userId!, userId))) return notAvailable();
    return ok(await listRankingBadges(userId));
  } catch (error) {
    console.error('[Rankings] badges GET error:', error);
    return fail('Internal server error', 500);
  }
});
