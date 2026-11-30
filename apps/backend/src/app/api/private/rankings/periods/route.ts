import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { listRankingPeriods } from '@/lib/rankings';

export const dynamic = 'force-dynamic';

/** GET /api/private/rankings/periods — months with rankings (newest first) and whether they are final. */
export const GET = withAuth(async () => {
  try {
    return ok(await listRankingPeriods());
  } catch (error) {
    console.error('[Rankings] periods GET error:', error);
    return fail('Internal server error', 500);
  }
});
