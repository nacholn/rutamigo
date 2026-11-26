import { getRequestConfig } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from '@rutamigo/config';

export const locales = SUPPORTED_LOCALES;
export type Locale = SupportedLocale;
export const defaultLocale: Locale = DEFAULT_LOCALE;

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
