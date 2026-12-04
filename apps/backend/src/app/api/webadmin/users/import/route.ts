import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { env } from '@/lib/env';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { checkUserBundle, importUserBundle } from '@/lib/user-import';

export const dynamic = 'force-dynamic';
/** Up to 100 Supabase accounts, one after another. */
export const maxDuration = 300;

/**
 * POST /api/webadmin/users/import `{ version: 1, items: UserImportItem[], dryRun? }` — demo
 * people for PRE: a confirmed Supabase account (@yopmail.com, DEMO_USER_PASSWORD) and a
 * finished profile each. 200 DemoImportResult · 400 { field } when the file itself is wrong ·
 * 403 { reason: 'disabled' } unless DEMO_IMPORT_ENABLED=true (never in PRO) or without a password.
 */
export const POST = withAdmin(async (request) => {
  try {
    if (!env.demoImportEnabled || !env.demoUserPassword) {
      return fail('Demo import is disabled in this environment', 403, { reason: 'disabled' });
    }
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['version', 'items', 'dryRun']);
    if (unknown) return unknown;
    if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
      return fail('Must be true or false', 400, { field: 'dryRun' });
    }
    const check = checkUserBundle(body);
    if (!check.ok) return fail(check.error, 400, { field: check.field });
    return ok(await importUserBundle(check, { dryRun: body.dryRun === true, password: env.demoUserPassword }));
  } catch (error) {
    console.error('[WebAdmin] Users import error:', error);
    return fail('Internal server error', 500);
  }
});
