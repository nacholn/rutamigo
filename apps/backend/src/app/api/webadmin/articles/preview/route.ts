import { ARTICLE_LIMITS } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { renderMarkdown } from '@/lib/markdown';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

/** POST /api/webadmin/articles/preview `{ bodyMd }` → `{ html }`, exactly as it will be saved. */
export const POST = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['bodyMd']);
    if (unknown) return unknown;
    if (typeof body.bodyMd !== 'string') return fail('Invalid text', 400, { field: 'bodyMd' });
    if (body.bodyMd.length > ARTICLE_LIMITS.bodyMax) return fail('Text too long', 400, { field: 'bodyMd' });
    return ok({ html: renderMarkdown(body.bodyMd) });
  } catch (error) {
    console.error('[WebAdmin] Article preview error:', error);
    return fail('Internal server error', 500);
  }
});
