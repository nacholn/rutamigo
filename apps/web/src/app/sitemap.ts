import type { MetadataRoute } from 'next';
import { ARTICLE_TYPES, WEB_LOCALES, articlePath, type ArticleLocale } from '@rutamigo/config';
import { getArticleSitemap } from '@/lib/articles-api';
import { getPublicSitemap } from '@/lib/seo-api';
import type { DetailSection } from '@/lib/seo-detail';
import { APP_URL } from '@/lib/seo';

/** Rebuilt on request (the API reads are cached), so new articles, meetups, groups and routes show up. */
export const dynamic = 'force-dynamic';

/** Public pages after the locale prefix ('' = landing). */
const PAGES: { path: string; priority: number }[] = [
  { path: '', priority: 1 },
  { path: '/groups', priority: 0.8 },
  { path: '/meetups', priority: 0.8 },
  { path: '/routes', priority: 0.7 },
];

const withDefault = (languages: Record<string, string>) => ({ ...languages, 'x-default': languages.es ?? Object.values(languages)[0] });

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
    WEB_LOCALES.map((locale) => ({
      url: `${APP_URL}/${locale}${path}`,
      changeFrequency: 'weekly' as const,
      priority,
      alternates: {
        languages: withDefault(Object.fromEntries(WEB_LOCALES.map((l) => [l, `${APP_URL}/${l}${path}`]))),
      },
    }))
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
    indexable[section].flatMap(({ slug, updatedAt }) => {
      const path = `/${section}/${slug}`;
      const languages = withDefault(Object.fromEntries(WEB_LOCALES.map((l) => [l, `${APP_URL}/${l}${path}`])));
      return WEB_LOCALES.map((locale) => ({
        url: `${APP_URL}/${locale}${path}`,
        lastModified: updatedAt,
        ...DETAILS[section],
        alternates: { languages },
      }));
    })
  );

  return [...pages, ...sections, ...articles, ...details];
}
