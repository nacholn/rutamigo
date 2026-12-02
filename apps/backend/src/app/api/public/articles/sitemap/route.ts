import { fail, ok } from '@/lib/api-response';
import { cachePublic } from '@/lib/article-api';
import { listArticleSitemap } from '@/lib/articles';

export const dynamic = 'force-dynamic';

/** GET /api/public/articles/sitemap — every published article: type, date, slug per locale. */
export async function GET() {
  try {
    return cachePublic(ok(await listArticleSitemap()), 3600);
  } catch (error) {
    console.error('[Articles] sitemap error:', error);
    return fail('Internal server error', 500);
  }
}
