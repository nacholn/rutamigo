import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { checkGroupBundle, importGroupBundle } from '@/lib/group-import';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';
/** Up to 100 groups with a photo download each. */
export const maxDuration = 300;

/**
 * POST /api/webadmin/groups/import `{ version: 1, items: GroupImportItem[], dryRun? }` — creates
 * each group with its owner and members (emails of active profiles) and its Commons cover.
 * 200 DemoImportResult (created / valid / skipped `exists` / failed `invalid` | `ref` + field,
 * `error`; `reason: 'image'` on a created one without cover) · 400 { field } for the file itself.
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
    const check = checkGroupBundle(body);
    if (!check.ok) return fail(check.error, 400, { field: check.field });
    return ok(await importGroupBundle(check, { dryRun: body.dryRun === true, adminUserId: request.userId! }));
  } catch (error) {
    console.error('[WebAdmin] Groups import error:', error);
    return fail('Internal server error', 500);
  }
});
