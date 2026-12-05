import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { isArticleCategory, isArticleLocale, isSportSlug } from '@rutamigo/config';
import { ArticleListPage, articleListMetadata } from '@/components/articles/ArticleListPage';
import { parsePage, type ArticleFilters } from '@/lib/articles-api';

/**
 * News of one category: /es/noticias/competiciones · /en/news/races (the middleware maps the
 * translated segment to this route; docs/features/FEATURE_ARTICLES.md, "Landings"). `?sport=`
 * narrows it; per request because of `?page=`, API reads cached (ARTICLE_REVALIDATE).
 */
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string; category: string }>;
  searchParams: Promise<{ page?: string; sport?: string }>;
};

async function resolve(props: Props) {
  const { locale, category } = await props.params;
  const search = await props.searchParams;
  if (!isArticleLocale(locale) || !isArticleCategory(category)) return null;
  const filters: ArticleFilters = { category, sport: isSportSlug(search.sport) ? search.sport : null };
  return { locale, filters, page: parsePage(search.page) };
}

export async function generateMetadata(props: Props) {
  const found = await resolve(props);
  return found ? articleListMetadata(found.locale, 'news', found.page, found.filters) : {};
}

export default async function NewsCategoryPage(props: Props) {
  const found = await resolve(props);
  if (!found) notFound();
  setRequestLocale(found.locale);
  return <ArticleListPage locale={found.locale} type="news" page={found.page} filters={found.filters} />;
}
