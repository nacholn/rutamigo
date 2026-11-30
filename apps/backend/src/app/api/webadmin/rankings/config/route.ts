import { parseRankingConfigPatch } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { getRankingConfigState, updateRankingConfig } from '@/lib/rankings-config';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/rankings/config — live config, defaults and last change. */
export const GET = withAdmin(async () => {
  try {
    return ok(await getRankingConfigState());
  } catch (error) {
    console.error('[WebAdmin] Rankings config GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/rankings/config — partial `{ general?: { <signal>?: { weight?, cap? } },
 * organizers?: ..., eligibility?: { minMeetups?, minActiveDays? } }` (parseRankingConfigPatch).
 * Applies from the next refresh; finalized months never change.
 */
export const PATCH = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400, { field: 'body', code: 'invalid_body' });
    const parsed = parseRankingConfigPatch(body);
    if (!parsed.ok) return fail('Invalid ranking config', 400, { field: parsed.field, code: parsed.code });
    return ok(await updateRankingConfig(parsed.value, request.userId!));
  } catch (error) {
    console.error('[WebAdmin] Rankings config PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
