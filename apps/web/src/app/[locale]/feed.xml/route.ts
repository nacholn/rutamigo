import { getTranslations } from 'next-intl/server';
import { ARTICLE_CATEGORIES, SPORT_SLUGS, isArticleLocale } from '@rutamigo/config';
import { getArticles } from '@/lib/articles-api';
import { buildRss } from '@/lib/rss';

/** Rebuilt at most every 10 minutes, like the article pages. */
export const revalidate = 600;

/** GET /{locale}/feed.xml — RSS 2.0 of the latest news in that language. */
export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isArticleLocale(locale)) return new Response('Not found', { status: 404 });
  const t = await getTranslations({ locale, namespace: 'articles' });
  const sportsT = await getTranslations({ locale, namespace: 'sports' });
  const { items } = await getArticles(locale, null, 1, 20);
  const categoryNames = Object.fromEntries([
    ...ARTICLE_CATEGORIES.map((c) => [c, t(`categories.${c}`)]),
    ...SPORT_SLUGS.map((s) => [s, sportsT(`${s}.name`)]),
  ]);
  const xml = buildRss({
    locale,
    title: t('feedTitle'),
    description: t('feedDescription'),
    items,
    categoryNames,
  });
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600',
    },
  });
}
