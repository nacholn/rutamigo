import type { MetadataRoute } from 'next';
import {
  ARTICLE_CATEGORIES,
  ARTICLE_TYPES,
  SPORT_SLUGS,
  WEB_LOCALES,
  articleLandingPath,
  articlePath,
  publicPath,
  type ArticleLanding,
  type ArticleLocale,
  type WebLocale,
} from '@rutamigo/config';
import { getArticleSitemap } from '@/lib/articles-api';
import { getCitiesWithGroups, getPublicSitemap } from '@/lib/seo-api';
import { detailPath, type DetailSection } from '@/lib/seo-detail';
import { APP_URL } from '@/lib/seo';

/** Rebuilt on request (the API reads are cached), so new articles, meetups, groups and routes show up. */
export const dynamic = 'force-dynamic';

/** Public pages, path per language (groups and meetups are translated). */
const PAGES: { path: (locale: WebLocale) => string; priority: number }[] = [
  { path: (l) => `/${l}`, priority: 1 },
  { path: (l) => publicPath(l, 'groups'), priority: 0.8 },
  { path: (l) => publicPath(l, 'meetups'), priority: 0.8 },
  { path: (l) => publicPath(l, 'cities'), priority: 0.7 },
  { path: (l) => `/${l}/routes`, priority: 0.7 },
];

const withDefault = (languages: Record<string, string>) => ({ ...languages, 'x-default': languages.es ?? Object.values(languages)[0] });

/** One entry per web locale of a page whose path changes with the language, with hreflang. */
function localized(
  path: (locale: WebLocale) => string,
  rest: Omit<MetadataRoute.Sitemap[number], 'url' | 'alternates'>
): MetadataRoute.Sitemap {
  const languages = withDefault(Object.fromEntries(WEB_LOCALES.map((l) => [l, `${APP_URL}${path(l)}`])));
  return WEB_LOCALES.map((locale) => ({ url: `${APP_URL}${path(locale)}`, ...rest, alternates: { languages } }));
}

const LANDINGS: ArticleLanding[] = [
  ...ARTICLE_CATEGORIES.map((value) => ({ kind: 'category' as const, value })),
  ...SPORT_SLUGS.map((value) => ({ kind: 'sport' as const, value })),
];

/** How often each kind of detail page changes and how it ranks against the rest. */
const DETAILS: Record<DetailSection, { priority: number; changeFrequency: 'daily' | 'weekly' | 'monthly' }> = {
  meetups: { priority: 0.6, changeFrequency: 'daily' },
  groups: { priority: 0.7, changeFrequency: 'weekly' },
  routes: { priority: 0.6, changeFrequency: 'monthly' },
};

/**
 * Static pages, the article sections, one entry per article translation and every indexable
 * meetup (upcoming), group and route in each web locale, all with hreflang.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = PAGES.flatMap(({ path, priority }) =>
    localized(path, { changeFrequency: 'weekly', priority })
  );

  const sections: MetadataRoute.Sitemap = ARTICLE_TYPES.flatMap((type) => {
    const languages = withDefault(Object.fromEntries(WEB_LOCALES.map((l) => [l, `${APP_URL}${articlePath(l, type)}`])));
    return WEB_LOCALES.map((locale) => ({
      url: `${APP_URL}${articlePath(locale, type)}`,
      changeFrequency: 'daily' as const,
      priority: 0.7,
      alternates: { languages },
    }));
  });

  const landings: MetadataRoute.Sitemap = ARTICLE_TYPES.flatMap((type) =>
    LANDINGS.flatMap((landing) =>
      localized((l) => articleLandingPath(l, type, landing), { changeFrequency: 'daily', priority: 0.6 })
    )
  );

  const cities: MetadataRoute.Sitemap = ((await getCitiesWithGroups()) ?? []).flatMap((city) =>
    localized((l) => publicPath(l, 'cities', city.slug), { changeFrequency: 'weekly', priority: 0.6 })
  );

  const articles: MetadataRoute.Sitemap = (await getArticleSitemap()).flatMap((entry) => {
    const translations = Object.entries(entry.alternates) as [ArticleLocale, string][];
    const languages = withDefault(
      Object.fromEntries(translations.map(([l, slug]) => [l, `${APP_URL}${articlePath(l, entry.type, slug)}`]))
    );
    return translations.map(([locale, slug]) => ({
      url: `${APP_URL}${articlePath(locale, entry.type, slug)}`,
      lastModified: entry.updatedAt,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
      alternates: { languages },
    }));
  });

  const indexable = await getPublicSitemap();
  const details: MetadataRoute.Sitemap = (Object.keys(DETAILS) as DetailSection[]).flatMap((section) =>
    indexable[section].flatMap(({ slug, updatedAt }) =>
      localized((l) => detailPath(l, section, slug), { lastModified: updatedAt, ...DETAILS[section] })
    )
  );

  return [...pages, ...sections, ...landings, ...cities, ...articles, ...details];
}
