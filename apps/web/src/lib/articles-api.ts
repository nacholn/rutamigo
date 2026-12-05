import {
  ARTICLE_LIMITS,
  ARTICLE_LOCALES,
  articleLandingPath,
  articlePath,
  isArticleCategory,
  primaryArticleLanding,
  isSportSlug,
  type ArticleAlternates,
  type ArticleCategory,
  type ArticleLocale,
  type ArticleLookup,
  type ArticleSitemapEntry,
  type ArticleSummary,
  type ArticleType,
  type PaginatedData,
  type SportSlug,
} from '@rutamigo/config';
import { fetchPublic } from './server-api';
import { APP_URL } from './seo';

/** How long a published change takes at most to show on the web (ISR, seconds). */
export const ARTICLE_REVALIDATE = 600;

export const absoluteUrl = (path: string) => `${APP_URL}${path}`;

/** `?sport=&category=` of the news list; anything outside the catalogue is ignored. */
export interface ArticleFilters {
  sport: SportSlug | null;
  category: ArticleCategory | null;
}

export const NO_FILTERS: ArticleFilters = { sport: null, category: null };

export const parseArticleFilters = (params: {
  sport?: string;
  category?: string;
}): ArticleFilters => ({
  sport: isSportSlug(params.sport) ? params.sport : null,
  category: isArticleCategory(params.category) ? params.category : null,
});

export const hasFilters = (filters: ArticleFilters) => Boolean(filters.sport || filters.category);

/** Link to a page of the list keeping the filters (`page` 1 is the bare URL). */
export function listHref(base: string, filters: ArticleFilters, page = 1): string {
  const qs = new URLSearchParams();
  if (filters.category) qs.set('category', filters.category);
  if (filters.sport) qs.set('sport', filters.sport);
  if (page > 1) qs.set('page', String(page));
  const query = qs.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * Where a filter combination lives (SEO): one filter → its landing (/es/noticias/competiciones,
 * /es/noticias/running); both → the category landing with `?sport=`; none → the bare list.
 * Page 2+ adds `?page=`.
 */
export function filtersHref(locale: ArticleLocale, type: ArticleType, filters: ArticleFilters, page = 1): string {
  const landing = primaryArticleLanding(filters);
  const base = landing ? articleLandingPath(locale, type, landing) : articlePath(locale, type);
  const qs = new URLSearchParams();
  if (filters.category && filters.sport) qs.set('sport', filters.sport);
  if (page > 1) qs.set('page', String(page));
  const query = qs.toString();
  return query ? `${base}?${query}` : base;
}

/** The page search engines should index for these filters (see articleListMetadata). */
export function filtersCanonical(locale: ArticleLocale, type: ArticleType, filters: ArticleFilters, page = 1): string {
  // Both filters: the category landing alone (a combination is not a page of its own).
  if (filters.category && filters.sport) return filtersHref(locale, type, { category: filters.category, sport: null });
  return filtersHref(locale, type, filters, page);
}

/** The same list in each language (hreflang and the language switch). */
export function filtersAlternates(type: ArticleType, filters: ArticleFilters): Record<ArticleLocale, string> {
  return Object.fromEntries(
    ARTICLE_LOCALES.map((l) => [l, filtersCanonical(l, type, filters)])
  ) as Record<ArticleLocale, string>;
}

/** Server-only: one page of published articles; an empty page when the backend is down. */
export async function getArticles(
  locale: ArticleLocale,
  type: ArticleType | null,
  page = 1,
  limit: number = ARTICLE_LIMITS.pageSize,
  filters: ArticleFilters = NO_FILTERS
): Promise<PaginatedData<ArticleSummary>> {
  const offset = (Math.max(1, page) - 1) * limit;
  const qs = new URLSearchParams({ locale, limit: String(limit), offset: String(offset) });
  if (type) qs.set('type', type);
  if (filters.category) qs.set('category', filters.category);
  if (filters.sport) qs.set('sport', filters.sport);
  const result = await fetchPublic<PaginatedData<ArticleSummary>>(`/api/public/articles?${qs}`, {
    revalidate: ARTICLE_REVALIDATE,
  });
  return result.ok ? result.data : { items: [], total: 0, limit, offset };
}

/**
 * Server-only: an article by locale and slug. `null` = it does not exist (404). A backend
 * failure throws, so an outage shows the error page instead of caching a 404.
 */
export async function getArticle(
  locale: ArticleLocale,
  slug: string
): Promise<ArticleLookup | null> {
  const result = await fetchPublic<ArticleLookup>(
    `/api/public/articles/${locale}/${encodeURIComponent(slug)}`,
    {
      revalidate: ARTICLE_REVALIDATE,
    }
  );
  if (result.ok) return result.data;
  if (result.status === 404) return null;
  throw new Error(`Articles API unavailable (${result.status})`);
}

/** Server-only: every published article (sitemap); empty when unavailable. */
export async function getArticleSitemap(): Promise<ArticleSitemapEntry[]> {
  const result = await fetchPublic<ArticleSitemapEntry[]>('/api/public/articles/sitemap', {
    revalidate: 3600,
  });
  return result.ok ? result.data : [];
}

/** Absolute URLs of an article per locale, for hreflang. */
export function articleLanguages(
  type: ArticleType,
  alternates: ArticleAlternates
): Record<string, string> {
  return Object.fromEntries(
    (Object.entries(alternates) as [ArticleLocale, string][]).map(([locale, slug]) => [
      locale,
      absoluteUrl(articlePath(locale, type, slug)),
    ])
  );
}

/** Section list path in every language (they differ: /es/noticias ↔ /en/news). */
export const sectionPaths = (type: ArticleType): Record<ArticleLocale, string> =>
  Object.fromEntries(ARTICLE_LOCALES.map((l) => [l, articlePath(l, type)])) as Record<
    ArticleLocale,
    string
  >;

/** The article's path in each language it exists in, or the section list for the others. */
export function localePaths(
  type: ArticleType,
  alternates: ArticleAlternates
): Record<ArticleLocale, string> {
  return Object.fromEntries(
    ARTICLE_LOCALES.map((l) => {
      const slug = alternates[l];
      return [l, slug ? articlePath(l, type, slug) : articlePath(l, type)];
    })
  ) as Record<ArticleLocale, string>;
}

/** `?page=` of the lists: 1 for anything that is not an integer above 1. */
export const parsePage = (value: string | undefined) => {
  const page = Number.parseInt(value ?? '', 10);
  return Number.isFinite(page) && page > 1 ? page : 1;
};

export const formatArticleDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(iso)
  );
