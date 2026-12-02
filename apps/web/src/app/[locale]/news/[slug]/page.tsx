import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { isArticleLocale } from '@rutamigo/config';
import { ArticleDetailPage, articleMetadata } from '@/components/articles/ArticleDetailPage';

/** One published news item (/es/noticias/{slug} · /en/news/{slug}). Rendered on first visit, then ISR. */
export const revalidate = 600;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata(props: Props) {
  const { locale, slug } = await props.params;
  if (!isArticleLocale(locale)) return {};
  return articleMetadata(locale, 'news', decodeURIComponent(slug));
}

export default async function NewsArticlePage(props: Props) {
  const { locale, slug } = await props.params;
  if (!isArticleLocale(locale)) notFound();
  setRequestLocale(locale);
  return <ArticleDetailPage locale={locale} type="news" slug={decodeURIComponent(slug)} />;
}
