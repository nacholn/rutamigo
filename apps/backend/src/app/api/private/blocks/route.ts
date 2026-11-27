import { fail, ok, readJson } from '@/lib/api-response';
import { blockUser } from '@/lib/blocks';
import { withTransaction } from '@/lib/db';
import { lockPair } from '@/lib/friends';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor, invalidUserId, noProfile, readUserId } from '@/lib/social-api';
import { getProfileStates, listBlockedUsers } from '@/lib/users';

export const dynamic = 'force-dynamic';

/** GET /api/private/blocks?cursor=&limit= — people I blocked, most recent first. */
export const GET = withAuth(async (request) => {
  try {
    const page = parseCursorParams(request.nextUrl.searchParams);
    if (!page) return invalidCursor();
    return ok(await listBlockedUsers(request.userId!, page));
  } catch (error) {
    console.error('[Blocks] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/blocks { userId } — blocks someone. In one transaction: removes the
 * friendship and pending requests both ways (and their notifications) and inserts the block.
 * Idempotent: blocking again answers 200 the same way.
 */
export const POST = withAuth(async (request) => {
  try {
    const target = readUserId(await readJson(request));
    if (!target) return invalidUserId();
    const viewer = request.userId!;
    if (target === viewer) return fail('You cannot block yourself', 400, { reason: 'self' });

    const outcome = await withTransaction(async (client) => {
      await lockPair(client, viewer, target);
      const profiles = await getProfileStates([viewer, target], client);
      if (!profiles.has(viewer)) return 'no_profile' as const;
      if (!profiles.has(target)) return 'not_found' as const;
      await blockUser(client, viewer, target);
      return 'blocked' as const;
    });

    if (outcome === 'no_profile') return noProfile();
    if (outcome === 'not_found') return fail('User not found', 404, { reason: 'user_not_available' });
    return ok({ userId: target, blocked: true });
  } catch (error) {
    console.error('[Blocks] POST error:', error);
    return fail('Internal server error', 500);
  }
});
