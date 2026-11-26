import type { MetadataRoute } from 'next';
import { SUPPORTED_LOCALES } from '@rutamigo/config';
import { APP_URL } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  return SUPPORTED_LOCALES.map((locale) => ({
    url: `${APP_URL}/${locale}`,
    changeFrequency: 'weekly',
    priority: 1,
    alternates: {
      languages: Object.fromEntries(SUPPORTED_LOCALES.map((l) => [l, `${APP_URL}/${l}`])),
    },
  }));
}
