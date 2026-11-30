import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { listRankings, parseRankingQuery } from '@/lib/rankings';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/rankings?period=YYYY-MM|current&category=general|organizers&sport=all|<slug>&limit=
 * Top `limit` (default 20, max 100) of the stored monthly ranking plus `me`. People blocked either
 * way are left out of the list but keep their computed ranks. See FEATURE_RANKINGS.md.
 */
export const GET = withAuth(async (request) => {
  try {
    const parsed = parseRankingQuery(request.nextUrl.searchParams, new Date());
    if (!parsed.ok) return fail(`Invalid ${parsed.field}`, 400, { field: parsed.field });
    return ok(await listRankings(request.userId!, parsed.value));
  } catch (error) {
    console.error('[Rankings] GET error:', error);
    return fail('Internal server error', 500);
  }
});
