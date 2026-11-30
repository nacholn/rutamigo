/**
 * schema.org builders (JSON-LD) for the public pages. Pure: the pages pass translated strings,
 * so the same builders serve every locale.
 */
import { APP_URL } from './seo';

export const SITE_NAME = 'Rutamigo';
const ORG_ID = `${APP_URL}/#organization`;
const SITE_ID = `${APP_URL}/#website`;

export function organizationLd(description: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID,
    name: SITE_NAME,
    url: APP_URL,
    logo: `${APP_URL}/icons/icon-512x512.png`,
    description,
  };
}

export function websiteLd(locale: string, description: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': SITE_ID,
    name: SITE_NAME,
    url: `${APP_URL}/${locale}`,
    inLanguage: locale,
    description,
    publisher: { '@id': ORG_ID },
  };
}

/** `<script type="application/ld+json">` body: escapes `<` so a string can never close the tag. */
export const jsonLdHtml = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');
