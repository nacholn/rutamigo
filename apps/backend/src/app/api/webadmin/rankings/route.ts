import { fail, ok } from '@/lib/api-response';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { parsePagination } from '@/lib/pagination';
import { listAdminRankings, parseRankingQuery } from '@/lib/rankings';

export const dynamic = 'force-dynamic';

const ADMIN_DEFAULT_LIMIT = 50;
const ADMIN_MAX_LIMIT = 200;

/**
 * GET /api/webadmin/rankings?period=&category=&sport=&limit=&offset= — every stored row (ranked
 * first, then unranked by score), without block filtering, with excluded / inactive flags,
 * email and breakdown.
 */
export const GET = withAdmin(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = parseRankingQuery(searchParams, new Date(), {
      defaultLimit: ADMIN_DEFAULT_LIMIT,
      maxLimit: ADMIN_MAX_LIMIT,
    });
    if (!parsed.ok) return fail(`Invalid ${parsed.field}`, 400, { field: parsed.field });
    const { offset } = parsePagination(searchParams, { defaultLimit: ADMIN_DEFAULT_LIMIT, maxLimit: ADMIN_MAX_LIMIT });
    return ok(await listAdminRankings({ ...parsed.value, offset }));
  } catch (error) {
    console.error('[WebAdmin] Rankings GET error:', error);
    return fail('Internal server error', 500);
  }
});
