import { fail, ok, readJson } from '@/lib/api-response';
import { checkBundle, importArticleBundle } from '@/lib/article-import';
import { rejectUnknown } from '@/lib/article-api';
import { query } from '@/lib/db';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';
/** Up to 100 articles with a photo download each. */
export const maxDuration = 300;

/**
 * POST /api/webadmin/articles/import `{ version: 1, items: ArticleImportItem[], dryRun? }` —
 * creates each item as an article (a draft unless it says otherwise), downloading its cover
 * photo from Wikimedia Commons. `dryRun` validates and writes nothing. 200 ArticleImportResult
 * (a row per item: created / valid / skipped `exists` / failed `invalid` + field, `error`; a
 * created one with `reason: 'image'` has no cover) · 400 { field } when the file itself is wrong.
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
    const check = checkBundle(body);
    if (!check.ok) return fail(check.error, 400, { field: check.field });

    const author = await query<{ id: string }>('SELECT id FROM profiles WHERE user_id = $1', [request.userId]);
    const result = await importArticleBundle(check, {
      dryRun: body.dryRun === true,
      authorProfileId: author.rows[0]?.id ?? null,
    });
    return ok(result);
  } catch (error) {
    console.error('[WebAdmin] Articles import error:', error);
    return fail('Internal server error', 500);
  }
});
