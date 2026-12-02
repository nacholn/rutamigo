import { ARTICLE_LIMITS, isArticleType, type ArticleSummary, type PaginatedData } from '@rutamigo/config';
import type { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api-response';
import { cachePublic, readClassFilters } from '@/lib/article-api';
import { listPublishedArticles, localeParam } from '@/lib/articles';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/articles?locale=es&type=news&category=&sport=&limit=&offset= — published
 * articles in that language, newest first (12 per page, up to 50). `sport` also keeps the general
 * ones (no sport). No auth; cached for 10 minutes.
 */
export async function GET(request: NextRequest) {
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
      category: filters.category,
      sport: filters.sport,
      limit,
      offset,
    });
    const data: PaginatedData<ArticleSummary> = { ...page, limit, offset };
    return cachePublic(ok(data));
  } catch (error) {
    console.error('[Articles] public list error:', error);
    return fail('Internal server error', 500);
  }
}
