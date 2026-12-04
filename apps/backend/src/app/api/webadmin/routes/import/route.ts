import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { checkRouteBundle, importRouteBundle } from '@/lib/route-import';

export const dynamic = 'force-dynamic';
/** Up to 100 routes, each with a map render and a photo download. */
export const maxDuration = 300;

/**
 * POST /api/webadmin/routes/import `{ version: 1, items: RouteImportItem[], dryRun? }` — creates
 * each route from its track points (as a GPX upload would), owned by `creatorEmail`, listed in
 * its `groups` (slugs) and with its Commons photo. 200 DemoImportResult · 400 { field } for the file.
 */
export const POST = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['version', 'items', 'dryRun']);
    if (unknown) return unknown;
    if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
      return fail('Must be true or false', 400, { field: 'dryRun' });
    }
    const check = checkRouteBundle(body);
    if (!check.ok) return fail(check.error, 400, { field: check.field });
    return ok(await importRouteBundle(check, { dryRun: body.dryRun === true }));
  } catch (error) {
    console.error('[WebAdmin] Routes import error:', error);
    return fail('Internal server error', 500);
  }
});
