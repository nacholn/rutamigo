import createMiddleware from 'next-intl/middleware';
import { locales, defaultLocale } from './i18n';

/**
 * Every page lives under /es or /en (English URL paths, translated UI).
 * The language is detected from the browser the first time and then kept in NEXT_LOCALE.
 */
export default createMiddleware({
  locales,
  defaultLocale,
  localePrefix: 'always',
  localeDetection: true,
});

export const config = {
  // Everything except the API, the auth route handlers, Next internals, the service
  // worker files and static files with an extension.
  matcher: [
    '/((?!api|auth|_next|_vercel|sw\\.js|workbox-.*\\.js|fallback-.*\\.js|.*\\..*).*)',
    '/',
  ],
};
