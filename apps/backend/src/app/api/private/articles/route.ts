import { ARTICLE_LIMITS, isArticleType, type ArticleSummary, type PaginatedData } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { readClassFilters } from '@/lib/article-api';
import { listPublishedArticles, localeParam } from '@/lib/articles';
import { withAuth } from '@/lib/middleware/withAuth';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/articles?locale=es&type=&category=&sport=&limit=&offset= — «Novedades» in the
 * private home: the published articles marked `show_in_private` about one of the viewer's sports
 * (or general, or every one while the profile has no sports), newest first.
 */
export const GET = withAuth(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const type = params.get('type') || null;
    if (type !== null && !isArticleType(type)) return fail('Invalid type', 400, { field: 'type' });
    const filters = readClassFilters(params);
    if (!filters.ok) return filters.response;
    const { limit, offset } = parsePagination(params, {
      defaultLimit: ARTICLE_LIMITS.pageSize,
      maxLimit: ARTICLE_LIMITS.listMax,
    });
    const page = await listPublishedArticles({
      locale: localeParam(params.get('locale')),
      type,
      privateOnly: true,
      category: filters.category,
      sport: filters.sport,
      forUserId: request.userId,
      limit,
      offset,
    });
    const data: PaginatedData<ArticleSummary> = { ...page, limit, offset };
    return ok(data);
  } catch (error) {
    console.error('[Articles] private list error:', error);
    return fail('Internal server error', 500);
  }
});
