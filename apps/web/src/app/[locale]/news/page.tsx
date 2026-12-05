import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { isArticleLocale } from '@rutamigo/config';
import { ArticleListPage, articleListMetadata } from '@/components/articles/ArticleListPage';
import { parseArticleFilters, parsePage } from '@/lib/articles-api';

/**
 * News list: /es/noticias · /en/news (the route is English; the middleware maps the Spanish path).
 * Rendered per request because of `?page=` (a static page would serve page 1 for every page);
 * the API reads stay cached for 10 minutes in the fetch cache (ARTICLE_REVALIDATE).
 * The filter chips link to the landings (/es/noticias/competiciones); a `?category=` /
 * `?sport=` here still filters, with the landing as canonical.
 */
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string; sport?: string; category?: string }>;
};

export async function generateMetadata(props: Props) {
  const { locale } = await props.params;
  const search = await props.searchParams;
  if (!isArticleLocale(locale)) return {};
  return articleListMetadata(locale, 'news', parsePage(search.page), parseArticleFilters(search));
}

export default async function NewsPage(props: Props) {
  const { locale } = await props.params;
  const search = await props.searchParams;
  if (!isArticleLocale(locale)) notFound();
  setRequestLocale(locale);
  return (
    <ArticleListPage locale={locale} type="news" page={parsePage(search.page)} filters={parseArticleFilters(search)} />
  );
}
