import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { CONTENT_PATHNAMES, pausedLocaleRedirect } from './lib/content-pathnames';
import { locales, defaultLocale } from './i18n';

/**
 * Every page lives under /es or /en (English URL paths, translated UI; only the articles have
 * a translated path: /es/noticias ↔ /en/news). The language is detected from the browser the
 * first time and then kept in NEXT_LOCALE. French is paused: /fr/* → 308 /en/*.
 */
const intl = createMiddleware({
  locales,
  defaultLocale,
  localePrefix: 'always',
  localeDetection: true,
  pathnames: CONTENT_PATHNAMES,
});

export default function middleware(request: NextRequest) {
  const target = pausedLocaleRedirect(request.nextUrl.pathname);
  if (target) {
    const url = request.nextUrl.clone();
    url.pathname = target;
    return NextResponse.redirect(url, 308);
  }
  return intl(request);
}

export const config = {
  // Everything except the API, the auth route handlers, Next internals, the service
  // worker files and static files with an extension.
  matcher: [
    '/((?!api|auth|_next|_vercel|sw\\.js|workbox-.*\\.js|fallback-.*\\.js|.*\\..*).*)',
    '/',
  ],
};
