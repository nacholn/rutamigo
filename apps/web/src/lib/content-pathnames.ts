import { ARTICLE_SECTIONS } from '@rutamigo/config';

/**
 * next-intl `pathnames` of the published content: the route is English (/[locale]/news) and
 * the Spanish URL is translated (/es/noticias). Every other path is the same in all languages
 * (rule 9 of CLAUDE.md; articles are the documented exception, for SEO).
 */
const section = (type: keyof typeof ARTICLE_SECTIONS) => ({
  es: `/${ARTICLE_SECTIONS[type].es}`,
  en: `/${ARTICLE_SECTIONS[type].en}`,
});

export const CONTENT_PATHNAMES = {
  '/news': section('news'),
  '/news/[slug]': { es: `${section('news').es}/[slug]`, en: `${section('news').en}/[slug]` },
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
