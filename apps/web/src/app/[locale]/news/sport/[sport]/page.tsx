import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { isArticleLocale, isSportSlug } from '@rutamigo/config';
import { ArticleListPage, articleListMetadata } from '@/components/articles/ArticleListPage';
import { parsePage } from '@/lib/articles-api';

/**
 * News of one sport: /es/noticias/running · /en/news/hiking (the middleware maps the translated
 * segment to this route; docs/features/FEATURE_ARTICLES.md, "Landings"). A category on top lives
 * at the category landing (`/es/noticias/competiciones?sport=trail`): the chips link there.
 */
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string; sport: string }>;
  searchParams: Promise<{ page?: string }>;
};

async function resolve(props: Props) {
  const { locale, sport } = await props.params;
  const search = await props.searchParams;
  if (!isArticleLocale(locale) || !isSportSlug(sport)) return null;
  return { locale, filters: { sport, category: null }, page: parsePage(search.page) };
}

export async function generateMetadata(props: Props) {
  const found = await resolve(props);
  return found ? articleListMetadata(found.locale, 'news', found.page, found.filters) : {};
}

export default async function NewsSportPage(props: Props) {
  const found = await resolve(props);
  if (!found) notFound();
  setRequestLocale(found.locale);
  return <ArticleListPage locale={found.locale} type="news" page={found.page} filters={found.filters} />;
}
