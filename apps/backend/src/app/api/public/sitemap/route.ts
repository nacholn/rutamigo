import { fail, ok } from '@/lib/api-response';
import { cachePublic } from '@/lib/article-api';
import { listPublicSitemap } from '@/lib/sitemap';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/sitemap — `PublicSitemap`: slugs of the indexable public meetups (upcoming),
 * groups and routes, for the web's sitemap.xml. Articles have their own /api/public/articles/sitemap.
 */
export async function GET() {
  try {
    return cachePublic(ok(await listPublicSitemap()), 3600);
  } catch (error) {
    console.error('[Sitemap] GET error:', error);
    return fail('Internal server error', 500);
  }
}
