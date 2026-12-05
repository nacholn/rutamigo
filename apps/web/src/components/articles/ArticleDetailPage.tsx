import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ArrowRight, ChevronRight, Users } from 'lucide-react';
import {
  articlePath,
  imageUrl,
  publicPath,
  type ArticleDetail,
  type ArticleLocale,
  type ArticleType,
} from '@rutamigo/config';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import {
  absoluteUrl,
  articleLanguages,
  formatArticleDate,
  getArticle,
  getArticles,
  localePaths,
} from '@/lib/articles-api';
import { articleLd, breadcrumbLd, jsonLdHtml } from '@/lib/structured-data';
import { ArticleCard } from './ArticleCard';
import { ArticleTags } from './ArticleTags';
import { PublicNewsFrame } from './PublicNewsFrame';
import { linkButton } from './styles';

/**
 * Loads the article of /[locale]/news/[slug]. A renamed slug, or a slug opened under another
 * section, answers a permanent redirect (308) to the right URL; anything else unknown is a 404.
 */
export async function loadArticle(
  locale: ArticleLocale,
  type: ArticleType,
  slug: string
): Promise<ArticleDetail> {
  const found = await getArticle(locale, slug);
  if (!found) notFound();
  if (found.kind === 'redirect') permanentRedirect(articlePath(locale, found.type, found.slug));
  if (found.article.type !== type) permanentRedirect(articlePath(locale, found.article.type, slug));
  return found.article;
}

export async function articleMetadata(
  locale: ArticleLocale,
  type: ArticleType,
  slug: string
): Promise<Metadata> {
  const article = await loadArticle(locale, type, slug);
  const languages = articleLanguages(article.type, article.alternates);
  const title = article.metaTitle || article.title;
  const description = article.metaDescription || article.excerpt || undefined;
  const canonical = absoluteUrl(articlePath(locale, article.type, article.slug));
  const image = article.coverImage
    ? {
        url: absoluteUrl(imageUrl(article.coverImage, 'large')),
        alt: article.coverAlt ?? article.title,
      }
    : undefined;
  return {
    title,
    description,
    alternates: {
      canonical,
      languages: { ...languages, 'x-default': languages.es ?? languages[locale] ?? canonical },
    },
    openGraph: {
      type: 'article',
      title,
      description,
      url: canonical,
      publishedTime: article.publishedAt,
      modifiedTime: article.updatedAt,
      ...(image ? { images: [image] } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(image ? { images: [image.url] } : {}),
    },
  };
}

/** One published news item. */
export async function ArticleDetailPage({
  locale,
  type,
  slug,
}: {
  locale: ArticleLocale;
  type: ArticleType;
  slug: string;
}) {
  const article = await loadArticle(locale, type, slug);
  const t = await getTranslations({ locale, namespace: 'articles' });
  const sportsT = await getTranslations({ locale, namespace: 'sports' });
  const more = (await getArticles(locale, type, 1, 4)).items
    .filter((a) => a.id !== article.id)
    .slice(0, 3);
  const path = articlePath(locale, article.type, article.slug);
  const sectionTitle = t(`sections.${article.type}.title`);

  const jsonLd = jsonLdHtml([
    articleLd({
      type: article.type,
      headline: article.title,
      description: article.metaDescription || article.excerpt,
      path,
      locale,
      publishedAt: article.publishedAt,
      updatedAt: article.updatedAt,
      image: article.coverImage ? absoluteUrl(imageUrl(article.coverImage, 'large')) : undefined,
      about: (article.sports ?? []).map((sport) => sportsT(`${sport}.name`)),
    }),
    breadcrumbLd([
      { name: t('breadcrumbHome'), path: `/${locale}` },
      { name: sectionTitle, path: articlePath(locale, article.type) },
      { name: article.title, path },
    ]),
  ]);

  return (
    <PublicNewsFrame
      locale={locale}
      alternates={localePaths(article.type, article.alternates)}
      jsonLd={jsonLd}
    >
      <article className="container-page max-w-3xl py-8 sm:py-12">
        <nav aria-label={t('breadcrumb')} className="mb-6">
          <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            <li>
              <Link href={`/${locale}`} className="hover:text-foreground hover:underline">
                {t('breadcrumbHome')}
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-4" />
            </li>
            <li>
              <Link
                href={articlePath(locale, article.type)}
                className="font-semibold text-primary hover:underline"
              >
                {sectionTitle}
              </Link>
            </li>
          </ol>
        </nav>

        <header className="space-y-4">
          {article.category && (
            <ArticleTags category={article.category} sports={article.sports ?? []} />
          )}
          <h1 className="font-heading text-3xl font-black leading-tight sm:text-4xl">
            {article.title}
          </h1>
          {article.excerpt && (
            <p className="text-xl leading-relaxed text-muted-foreground">{article.excerpt}</p>
          )}
          <p className="text-sm text-muted-foreground">
            <time dateTime={article.publishedAt}>
              {t('publishedOn', { date: formatArticleDate(article.publishedAt, locale) })}
            </time>
            {/* A visible "updated" date backs dateModified in the JSON-LD. */}
            {article.updatedAt.slice(0, 10) > article.publishedAt.slice(0, 10) && (
              <>
                {' · '}
                <time dateTime={article.updatedAt}>
                  {t('updatedOn', { date: formatArticleDate(article.updatedAt, locale) })}
                </time>
              </>
            )}
            {' · '}
            {t('readingTime', { count: article.readingMinutes })}
          </p>
        </header>

        {article.coverImage && (
          <figure className="mt-8 space-y-2">
            <ResponsiveImage
              pathBase={article.coverImage}
              alt={article.coverAlt ?? ''}
              size="large"
              sizes="(max-width: 768px) 100vw, 768px"
              loading="eager"
              className="aspect-[16/9] w-full rounded-2xl"
            />
            {/* Author and licence of a photo that is not ours (CC BY / BY-SA require it). */}
            {article.coverCredit && (
              <figcaption className="text-right text-xs text-muted-foreground">
                {t('photoCredit', { credit: article.coverCredit })}
              </figcaption>
            )}
          </figure>
        )}

        <div
          className="article-body mt-8"
          // Rendered from Markdown and sanitised with an allow-list in the backend (lib/markdown).
          dangerouslySetInnerHTML={{ __html: article.bodyHtml }}
        />

        <aside
          aria-label={t('ctaLabel')}
          className="mt-12 space-y-3 rounded-2xl bg-ink p-6 text-paper dark:bg-card dark:ring-1 dark:ring-border"
        >
          <p className="flex items-center gap-2 font-heading text-lg font-bold">
            <Users className="size-5 text-sun" aria-hidden="true" />
            {t('ctaTitle')}
          </p>
          <p className="text-paper/80">{t('ctaText')}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href={`/${locale}/register`} className={linkButton.sun}>
              {t('ctaJoin')}
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link href={publicPath(locale, 'groups')} className={linkButton.onInk}>
              {t('ctaGroups')}
            </Link>
          </div>
        </aside>
      </article>

      {more.length > 0 && (
        <section aria-labelledby="more-articles" className="border-t border-border bg-card">
          <div className="container-page space-y-6 py-10 sm:py-14">
            <h2 id="more-articles" className="font-heading text-2xl font-black">
              {t('more')}
            </h2>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {more.map((item) => (
                <li key={item.id} className="flex">
                  <ArticleCard article={item} headingLevel="h3" className="w-full" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </PublicNewsFrame>
  );
}
