import { isArticleStatus, isArticleType, type AdminArticleSummary, type PaginatedData } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { isUniqueViolation, nothingToPublish, readClassFilters, rejectUnknown, slugTaken } from '@/lib/article-api';
import { canPublish, insertArticle, listAdminArticles, parseArticleInput, saveArticle } from '@/lib/articles';
import { query, withTransaction } from '@/lib/db';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/articles?type=&status=&category=&sport=&search=&limit=&offset= — last edited first. */
export const GET = withAdmin(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const type = params.get('type') || null;
    const status = params.get('status') || null;
    if (type !== null && !isArticleType(type)) return fail('Invalid type', 400, { field: 'type' });
    if (status !== null && !isArticleStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const filters = readClassFilters(params);
    if (!filters.ok) return filters.response;
    const search = params.get('search')?.trim().slice(0, 100) || null;
    const { limit, offset } = parsePagination(params, { defaultLimit: 25, maxLimit: 100 });

    const page = await listAdminArticles({
      type,
      status,
      category: filters.category,
      sport: filters.sport,
      search,
      limit,
      offset,
    });
    const data: PaginatedData<AdminArticleSummary> = { ...page, limit, offset };
    return ok(data);
  } catch (error) {
    console.error('[WebAdmin] Articles GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/webadmin/articles { type, translations, status? } — creates the article (a draft
 * unless `status: 'published'`). 201 `{ id }` · 400 { field } · 409 { field: 'slug' }.
 */
export const POST = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['type', 'status', 'category', 'sports', 'translations']);
    if (unknown) return unknown;
    const parsed = parseArticleInput(body, true);
    if (!parsed.ok) return fail(parsed.error, 400, { field: parsed.field });
    const value = parsed.value;
    if (value.status === 'published' && !canPublish(value.translations)) return nothingToPublish();

    const author = await query<{ id: string }>('SELECT id FROM profiles WHERE user_id = $1', [request.userId]);
    let id: string;
    try {
      id = await withTransaction(async (db) => {
        const newId = await insertArticle(db, author.rows[0]?.id ?? null, value.type!);
        await saveArticle(db, newId, value);
        return newId;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return slugTaken();
      throw error;
    }
    return ok({ id }, 201, 'Article created');
  } catch (error) {
    console.error('[WebAdmin] Articles POST error:', error);
    return fail('Internal server error', 500);
  }
});
