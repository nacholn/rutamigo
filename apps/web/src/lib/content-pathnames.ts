import {
  ARTICLE_LANDINGS,
  ARTICLE_SECTIONS,
  articleLandingSegment,
  PUBLIC_SECTIONS,
  PUBLIC_SECTION_ROUTES,
  type ArticleLanding,
  type PublicSection,
} from '@rutamigo/config';

/**
 * next-intl `pathnames` of the public, indexable sections: the route is English
 * (/[locale]/news, /[locale]/groups) and the Spanish URL is translated (/es/noticias, /es/grupos,
 * /es/citas). The untranslated form answers a redirect. Private pages keep English paths
 * (rule 9 of CLAUDE.md; news, groups and meetups are the documented exception, for SEO).
 */
const section = (type: keyof typeof ARTICLE_SECTIONS) => ({
  es: `/${ARTICLE_SECTIONS[type].es}`,
  en: `/${ARTICLE_SECTIONS[type].en}`,
});

/**
 * Internal route of a news landing (app/[locale]/news/category/[category],
 * app/[locale]/news/sport/[sport]); outside it is /es/noticias/competiciones · /en/news/races.
 * next-intl tries static templates before `/news/[slug]`, so a landing word never reaches the
 * article page (and the backend refuses those words as slugs).
 */
export const articleLandingRoute = (landing: ArticleLanding) => `/news/${landing.kind}/${landing.value}`;

const newsLandings = Object.fromEntries(
  ARTICLE_LANDINGS.map((landing) => [
    articleLandingRoute(landing),
    {
      es: `${section('news').es}/${articleLandingSegment('es', landing)}`,
      en: `${section('news').en}/${articleLandingSegment('en', landing)}`,
    },
  ])
);

const publicSection = (key: PublicSection, suffix = '') => ({
  es: `/${PUBLIC_SECTIONS[key].es}${suffix}`,
  en: `/${PUBLIC_SECTIONS[key].en}${suffix}`,
});

export const CONTENT_PATHNAMES: Record<string, { es: string; en: string }> = {
  '/news': section('news'),
  '/news/[slug]': { es: `${section('news').es}/[slug]`, en: `${section('news').en}/[slug]` },
  ...newsLandings,
  [PUBLIC_SECTION_ROUTES.groups]: publicSection('groups'),
  [`${PUBLIC_SECTION_ROUTES.cities}`]: publicSection('cities'),
  [`${PUBLIC_SECTION_ROUTES.cities}/[city]`]: publicSection('cities', '/[city]'),
  [`${PUBLIC_SECTION_ROUTES.groups}/[slug]`]: publicSection('groups', '/[slug]'),
  [PUBLIC_SECTION_ROUTES.meetups]: publicSection('meetups'),
  [`${PUBLIC_SECTION_ROUTES.meetups}/[idOrSlug]`]: publicSection('meetups', '/[idOrSlug]'),
};

/**
 * Paused locales and where they go: /fr and /fr/* answer a 308 to the same path in English, so
 * old links (push notifications, shared URLs, profiles with locale 'fr') keep working.
 * Returns null when the path is not under a paused locale.
 */
export const PAUSED_LOCALES: Record<string, string> = { fr: 'en' };

export function pausedLocaleRedirect(pathname: string): string | null {
  const match = /^\/([a-z]{2})(\/.*)?$/.exec(pathname);
  if (!match) return null;
  const target = PAUSED_LOCALES[match[1]];
  return target ? `/${target}${match[2] ?? ''}` : null;
}

