import { fail, ok, readJson } from '@/lib/api-response';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { getRankingExclusion, setRankingExclusion } from '@/lib/rankings';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/users/:userId/ranking — `{ userId, exclude }`. */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const { userId } = params;
    if (!isUuid(userId)) return fail('Invalid user id', 400, { field: 'userId' });
    const exclude = await getRankingExclusion(userId);
    if (exclude === null) return fail('User not found', 404);
    return ok({ userId, exclude });
  } catch (error) {
    console.error('[WebAdmin] User ranking GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/users/:userId/ranking — `{ exclude: boolean }`. An excluded user keeps
 * their rows but gets no position from the next refresh on (lists of open months hide them at
 * once); finalized months stay as awarded, but their badges are hidden while excluded.
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const { userId } = params;
    if (!isUuid(userId)) return fail('Invalid user id', 400, { field: 'userId' });
    const body = await readJson<{ exclude?: unknown }>(request);
    if (!body || typeof body.exclude !== 'boolean') {
      return fail('exclude must be a boolean', 400, { field: 'exclude' });
    }
    if (!(await setRankingExclusion(userId, body.exclude))) return fail('User not found', 404);
    return ok({ userId, exclude: body.exclude });
  } catch (error) {
    console.error('[WebAdmin] User ranking PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
