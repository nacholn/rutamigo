import { getRequestConfig } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, WEB_LOCALES, type WebLocale } from '@rutamigo/config';

/** Locales the web serves: es and en (French is paused; /fr/* redirects to /en/*, see middleware). */
export const locales = WEB_LOCALES;
export type Locale = WebLocale;
export const defaultLocale: Locale = DEFAULT_LOCALE as Locale;

export function isLocale(value: string | undefined): value is Locale {
  return !!value && (locales as readonly string[]).includes(value);
}

export default getRequestConfig(async ({ requestLocale }) => {
  const locale = await requestLocale;
  if (!isLocale(locale)) notFound();

  return {
    locale,
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
