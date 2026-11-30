import { isRankingPeriod, rankingPeriodOf } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { refreshRankings } from '@/lib/rankings-refresh';

export const dynamic = 'force-dynamic';

/** An empty body is fine; anything else must be a JSON object. */
async function readOptionalJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.trim() === '') return {};
  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/webadmin/rankings/refresh — `{ period? }` (YYYY-MM, not in the future; default: the
 * open months, as the worker does). Finalized months are reported as `final` and not touched.
 */
export const POST = withAdmin(async (request) => {
  try {
    const now = new Date();
    const body = await readOptionalJson(request);
    if (!body) return fail('Invalid JSON body', 400, { field: 'body' });
    const { period } = body;
    if (period !== undefined && (!isRankingPeriod(period) || period > rankingPeriodOf(now))) {
      return fail('Invalid period', 400, { field: 'period' });
    }
    return ok(await refreshRankings(now, { period: period as string | undefined }));
  } catch (error) {
    console.error('[WebAdmin] Rankings refresh error:', error);
    return fail('Internal server error', 500);
  }
});
