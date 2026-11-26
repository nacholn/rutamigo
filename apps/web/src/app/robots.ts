import type { MetadataRoute } from 'next';
import { SUPPORTED_LOCALES } from '@rutamigo/config';
import { APP_URL } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', ...SUPPORTED_LOCALES.map((l) => `/${l}/private`)],
    },
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
