import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft, ArrowRight, Newspaper, Rss } from 'lucide-react';
import {
  ARTICLE_CATEGORIES,
  ARTICLE_LIMITS,
  SPORT_SLUGS,
  articleLandingPath,
  articlePath,
  primaryArticleLanding,
  type ArticleLanding,
  type ArticleLocale,
  type ArticleType,
} from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ListEmptyState } from '@/components/ui/ListGrid';
import {
  NO_FILTERS,
  absoluteUrl,
  filtersAlternates,
  filtersCanonical,
  filtersHref,
  getArticles,
  hasFilters,
  type ArticleFilters,
} from '@/lib/articles-api';
import { breadcrumbLd, itemListLd, jsonLdHtml } from '@/lib/structured-data';
import { ArticleCard } from './ArticleCard';
import { linkButton } from './styles';
import { PublicNewsFrame } from './PublicNewsFrame';

/** Message keys of a list: the section's, or the landing's (articles.landings.<kind>.<value>). */
const textKeys = (type: ArticleType, landing: ArticleLanding | null) =>
  landing ? `landings.${landing.kind}.${landing.value}` : `sections.${type}`;

/**
 * Metadata of /es/noticias · /en/news and of its landings (/es/noticias/competiciones,
 * /es/noticias/running): each landing has its own title, description and canonical. Page 2+
 * canonicalises to itself; a category + sport combination to the category landing.
 */
export async function articleListMetadata(
  locale: ArticleLocale,
  type: ArticleType,
  page: number,
  filters: ArticleFilters = NO_FILTERS
): Promise<Metadata> {
  const landing = primaryArticleLanding(filters);
  const t = await getTranslations({ locale, namespace: `articles.${textKeys(type, landing)}` });
  const languages = Object.fromEntries(
    Object.entries(filtersAlternates(type, filters)).map(([l, path]) => [l, absoluteUrl(path)])
  );
  const title = page > 1 ? `${t('metaTitle')} (${page})` : t('metaTitle');
  const url = landing ? articleLandingPath(locale, type, landing) : articlePath(locale, type);
  return {
    title,
    description: t('metaDescription'),
    alternates: {
      canonical: absoluteUrl(filtersCanonical(locale, type, filters, page)),
      languages: { ...languages, 'x-default': languages.es },
      types: { 'application/rss+xml': absoluteUrl(`/${locale}/feed.xml`) },
    },
    openGraph: {
      type: 'website',
      title: t('metaTitle'),
      description: t('metaDescription'),
      url,
    },
  };
}

/** Chips of one filter: «all» plus each value; the active one has aria-current. */
function FilterChips<T extends string>({
  label,
  allLabel,
  values,
  active,
  href,
  name,
}: {
  label: string;
  allLabel: string;
  values: readonly T[];
  active: T | null;
  href: (value: T | null) => string;
  name: (value: T) => string;
}) {
  const chip = (value: T | null, text: string) => {
    const current = value === active;
    return (
      <li key={value ?? 'all'}>
        <Link
          href={href(value)}
          aria-current={current ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold transition-colors',
            current
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-card hover:border-primary'
          )}
        >
          {text}
        </Link>
      </li>
    );
  };
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-muted-foreground">{label}</p>
      <ul className="flex flex-wrap gap-2">
        {chip(null, allLabel)}
        {values.map((value) => chip(value, name(value)))}
      </ul>
    </div>
  );
}

/**
 * List of published news, newest first, 12 per page, filterable by category and sport. The chips
 * link to the landings (filtersHref), so each filter has its own indexable URL.
 */
export async function ArticleListPage({
  locale,
  type,
  page,
  filters = NO_FILTERS,
}: {
  locale: ArticleLocale;
  type: ArticleType;
  page: number;
  filters?: ArticleFilters;
}) {
  const t = await getTranslations({ locale, namespace: 'articles' });
  const sportsT = await getTranslations({ locale, namespace: 'sports' });
  const data = await getArticles(locale, type, page, ARTICLE_LIMITS.pageSize, filters);
  const pages = Math.max(1, Math.ceil(data.total / ARTICLE_LIMITS.pageSize));
  const base = articlePath(locale, type);
  const sectionTitle = t(`sections.${type}.title`);
  const landing = primaryArticleLanding(filters);
  const keys = textKeys(type, landing);
  const href = (next: ArticleFilters, nextPage = 1) => filtersHref(locale, type, next, nextPage);

  const jsonLd = jsonLdHtml([
    breadcrumbLd([
      { name: t('breadcrumbHome'), path: `/${locale}` },
      { name: sectionTitle, path: base },
      ...(landing ? [{ name: t(`${keys}.title`), path: articleLandingPath(locale, type, landing) }] : []),
    ]),
    ...(data.items.length > 0
      ? [
          itemListLd(
            data.items.map((a) => ({ name: a.title, path: articlePath(locale, a.type, a.slug) }))
          ),
        ]
      : []),
  ]);

  return (
    <PublicNewsFrame locale={locale} alternates={filtersAlternates(type, filters)} jsonLd={jsonLd}>
      <section className="border-b border-border bg-card">
        <div className="container-page py-10 sm:py-14">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-route text-paper">
              <Newspaper className="size-8" aria-hidden="true" />
            </span>
            <div className="space-y-2">
              {landing && (
                <Link href={base} className="text-sm font-semibold text-muted-foreground hover:text-foreground">
                  {sectionTitle}
                </Link>
              )}
              <h1 className="font-heading text-3xl font-black sm:text-4xl">{t(`${keys}.title`)}</h1>
              <p className="max-w-2xl text-lg text-muted-foreground">{t(`${keys}.intro`)}</p>
            </div>
          </div>
        </div>
      </section>

      <div className="container-page space-y-10 py-10 sm:py-14">
        <nav aria-label={t('filters.label')} className="space-y-4" data-testid="article-filters">
          <FilterChips
            label={t('filters.category')}
            allLabel={t('filters.allCategories')}
            values={ARTICLE_CATEGORIES}
            active={filters.category}
            href={(category) => href({ ...filters, category })}
            name={(category) => t(`categories.${category}`)}
          />
          <FilterChips
            label={t('filters.sport')}
            allLabel={t('filters.allSports')}
            values={SPORT_SLUGS}
            active={filters.sport}
            href={(sport) => href({ ...filters, sport })}
            name={(sport) => sportsT(`${sport}.name`)}
          />
        </nav>

        {data.items.length === 0 ? (
          hasFilters(filters) ? (
            <ListEmptyState
              icon={<Newspaper />}
              title={t('emptyFiltered')}
              action={
                <Link href={base} className={linkButton.outline}>
                  {t('clearFilters')}
                </Link>
              }
            />
          ) : (
            <ListEmptyState icon={<Newspaper />} title={t('empty')} />
          )
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="article-list">
            {data.items.map((article) => (
              <li key={article.id} className="flex">
                <ArticleCard article={article} className="w-full" />
              </li>
            ))}
          </ul>
        )}

        {pages > 1 && (
          <nav
            aria-label={t('pagination')}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            {page > 1 ? (
              <Link
                href={href(filters, page - 1)}
                rel="prev"
                className={linkButton.outline}
              >
                <ArrowLeft aria-hidden="true" />
                {t('previous')}
              </Link>
            ) : (
              <span />
            )}
            <p className="font-semibold">{t('pageOf', { page, pages })}</p>
            {page < pages ? (
              <Link
                href={href(filters, page + 1)}
                rel="next"
                className={linkButton.outline}
              >
                {t('next')}
                <ArrowRight aria-hidden="true" />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}

        <a
          href={`/${locale}/feed.xml`}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center gap-2 font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          <Rss className="size-4" aria-hidden="true" />
          {t('rss')}
        </a>
      </div>
    </PublicNewsFrame>
  );
}
