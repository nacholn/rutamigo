import { fail, ok } from '@/lib/api-response';
import { isBlockedEitherWay } from '@/lib/blocks';
import { areFriends, listFriends } from '@/lib/friends';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor, invalidUserId, notAvailable } from '@/lib/social-api';
import { getProfileStates, MAX_NAME_QUERY_LENGTH } from '@/lib/users';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/friends?userId=&q=&cursor=&limit= — friends by name. Without userId, mine.
 * Another person's list only if we are friends (403 not_friends otherwise; 404 if they are not
 * available). People blocked either way with me never appear.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const viewer = request.userId!;
    const rawUserId = searchParams.get('userId');
    if (rawUserId !== null && !isUuid(rawUserId)) return invalidUserId();
    const owner = rawUserId ? rawUserId.toLowerCase() : viewer;

    const q = searchParams.get('q');
    if (q !== null && q.length > MAX_NAME_QUERY_LENGTH) return fail('Search too long', 400, { field: 'q' });
    const page = parseCursorParams(searchParams, { kind: 'text' });
    if (!page) return invalidCursor();

    if (owner !== viewer) {
      const profiles = await getProfileStates([owner]);
      if (!profiles.get(owner)?.isActive || (await isBlockedEitherWay(viewer, owner))) {
        return notAvailable();
      }
      if (!(await areFriends(viewer, owner))) {
        return fail('Only friends can see this list', 403, { reason: 'not_friends' });
      }
    }

    return ok(await listFriends(viewer, owner, q, page));
  } catch (error) {
    console.error('[Friends] GET error:', error);
    return fail('Internal server error', 500);
  }
});
