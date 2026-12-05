/**
 * Translated paths of the public web (SEO): the Next routes are English (/[locale]/groups) and
 * the web middleware (next-intl `pathnames`) serves the Spanish ones (/es/grupos). Every link to
 * a public section goes through `publicPath` so the two never drift apart.
 * Private pages (/[locale]/private/*) keep English paths.
 */

import { isWebLocale, type WebLocale } from './constants';

export const PUBLIC_SECTIONS = {
  groups: { es: 'grupos', en: 'groups' },
  meetups: { es: 'citas', en: 'meetups' },
  /** City directory of groups (docs/features/FEATURE_CITY_DIRECTORY.md). */
  cities: { es: 'grupos/ciudades', en: 'groups/cities' },
} as const satisfies Record<string, Record<WebLocale, string>>;

export type PublicSection = keyof typeof PUBLIC_SECTIONS;

/** Next route (English, without locale) of each section, the key of the `pathnames` map. */
export const PUBLIC_SECTION_ROUTES: Record<PublicSection, string> = {
  groups: '/groups',
  meetups: '/meetups',
  cities: '/groups/cities',
};

/** Paused or unknown locales use the English segments (they redirect to /en anyway). */
const webLocale = (locale: string): WebLocale => (isWebLocale(locale) ? locale : 'en');

/** `/es/grupos`, `/es/grupos/trail-vigo`, `/en/groups/cities/vigo`. */
export function publicPath(locale: string, section: PublicSection, slug?: string): string {
  const base = `/${locale}/${PUBLIC_SECTIONS[section][webLocale(locale)]}`;
  return slug ? `${base}/${encodeURIComponent(slug)}` : base;
}

/** The same page in every web language (hreflang and the language switch). */
export function publicAlternates(section: PublicSection, slug?: string): Record<WebLocale, string> {
  return { es: publicPath('es', section, slug), en: publicPath('en', section, slug) };
}

/**
 * Words a group slug may not take: the city directory lives at /groups/cities (/grupos/ciudades),
 * a static route that would hide a group with that slug.
 */
export const RESERVED_PUBLIC_GROUP_SLUGS = ['cities', 'ciudades'] as const;
