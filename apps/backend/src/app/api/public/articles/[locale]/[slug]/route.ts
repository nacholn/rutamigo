import { isArticleLocale, isArticleSlug } from '@rutamigo/config';
import type { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api-response';
import { articleNotFound, cachePublic } from '@/lib/article-api';
import { findPublishedArticle } from '@/lib/articles';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/articles/:locale/:slug — ArticleLookup: the published article, or
 * `{ kind: 'redirect', type, slug }` when the slug was renamed (the web answers 308). 404 for
 * drafts, scheduled articles and unknown slugs.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ locale: string; slug: string }> }) {
  try {
    const { locale, slug } = await context.params;
    if (!isArticleLocale(locale) || !isArticleSlug(slug)) return articleNotFound();
    const found = await findPublishedArticle(locale, slug);
    return found ? cachePublic(ok(found)) : articleNotFound();
  } catch (error) {
    console.error('[Articles] public detail error:', error);
    return fail('Internal server error', 500);
  }
}
