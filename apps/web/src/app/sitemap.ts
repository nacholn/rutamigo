import type { MetadataRoute } from 'next';
import { SUPPORTED_LOCALES } from '@rutamigo/config';
import { APP_URL } from '@/lib/seo';

/** Public pages after the locale prefix ('' = landing). Group, meetup and route slugs are not enumerated yet. */
const PAGES: { path: string; priority: number }[] = [
  { path: '', priority: 1 },
  { path: '/groups', priority: 0.8 },
  { path: '/meetups', priority: 0.8 },
  { path: '/routes', priority: 0.7 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.flatMap(({ path, priority }) =>
    SUPPORTED_LOCALES.map((locale) => ({
      url: `${APP_URL}/${locale}${path}`,
      changeFrequency: 'weekly' as const,
      priority,
      alternates: {
        languages: Object.fromEntries(SUPPORTED_LOCALES.map((l) => [l, `${APP_URL}/${l}${path}`])),
      },
    }))
  );
}
