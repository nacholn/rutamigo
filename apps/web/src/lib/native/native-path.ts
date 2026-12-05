/**
 * Path helpers for the Capacitor build (apps/native, docs/deployment/FEATURE_NATIVE_APPS.md).
 *
 * The native app ships a static export of this app, which can only pre-render a
 * dynamic segment once. capacitor-next-native-kit (`cnnk build`) exports every `[param]`
 * page with the placeholder value "_", so inside the app a URL such as
 *   /es/private/meetups/123/participants
 * must be served as
 *   /es/private/meetups/_/participants/?id=123
 * toNativePath() does that rewrite and restoreNativeParams() does the reverse for
 * useParams(). On the web both are no-ops (isNativeBuild is false).
 *
 * NEXT_PUBLIC_NATIVE_ROUTES is a JSON array of every page template in the native
 * bundle (e.g. "/[locale]/private/meetups/[id]"), injected by the build.
 *
 * The kit's next/link and next/navigation overrides import this module: keep its exports
 * (isNativeBuild, isNativeRoute, toNativePath, toNativeTarget, restoreNativeParams).
 *
 * Pages must read route ids with useParams() (not the `params` prop): only the client
 * hook sees the real id restored from the query string.
 */

import { WEB_LOCALES } from '@rutamigo/config';

export const isNativeBuild = process.env.NEXT_PUBLIC_IS_NATIVE_APP === 'true';

export const NATIVE_PLACEHOLDER = '_';

type Template = string[];

function parseTemplates(raw: string | undefined): Template[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((t): t is string => typeof t === 'string')
      .map((t) => t.split('/').filter(Boolean));
  } catch {
    return [];
  }
}

const NATIVE_ROUTES = parseTemplates(process.env.NEXT_PUBLIC_NATIVE_ROUTES);

const isDynamic = (segment: string) => /^\[[^.\]]+\]$/.test(segment);
const paramName = (segment: string) => segment.slice(1, -1);

/** Static segments beat dynamic ones, compared left to right (Next.js precedence). */
function compareSpecificity(a: Template, b: Template): number {
  for (let i = 0; i < a.length; i++) {
    const diff = Number(isDynamic(a[i])) - Number(isDynamic(b[i]));
    if (diff !== 0) return diff;
  }
  return 0;
}

function matchTemplate(segments: string[], templates: Template[]): Template | undefined {
  return templates
    .filter((t) => t.length === segments.length && t.every((s, i) => isDynamic(s) || s === segments[i]))
    .sort(compareSpecificity)[0];
}

/** Same list as `locales` in src/i18n.ts (not imported from there: that module is server-only). */
export const NATIVE_LOCALES = WEB_LOCALES;

function currentLocale(): string {
  if (typeof window === 'undefined') return NATIVE_LOCALES[0];
  const fromPath = window.location.pathname.split('/').filter(Boolean)[0];
  if (fromPath && (NATIVE_LOCALES as readonly string[]).includes(fromPath)) return fromPath;
  const fromHtml = document.documentElement.lang?.slice(0, 2);
  return fromHtml && (NATIVE_LOCALES as readonly string[]).includes(fromHtml) ? fromHtml : NATIVE_LOCALES[0];
}

/**
 * Adds the current locale to app paths written without it ("/private/meetups").
 * On the web the next-intl middleware does this; the native app has no middleware,
 * so without it such paths match no bundled page and would open in the browser.
 */
export function withLocalePrefix(href: string, locale: string = currentLocale()): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const first = href.split(/[/?#]/)[1] ?? '';
  if ((NATIVE_LOCALES as readonly string[]).includes(first)) return href;
  return href === '/' ? `/${locale}/` : `/${locale}${href}`;
}

/**
 * Rewrites an in-app href to the URL of its pre-rendered placeholder page.
 * Leaves absolute URLs, anchors, static routes and already-rewritten hrefs untouched
 * (but adds the locale to paths written without one).
 */
export function toNativePath(href: string, templates: Template[] = NATIVE_ROUTES): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  if (templates.length > 0) href = withLocalePrefix(href);

  const hashIndex = href.indexOf('#');
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const queryIndex = beforeHash.indexOf('?');
  const pathname = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  const query = new URLSearchParams(queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '');

  const segments = pathname.split('/').filter(Boolean);
  const template = matchTemplate(segments, templates);
  if (!template) return href;

  let rewritten = false;
  const nativeSegments = segments.map((segment, i) => {
    // The first segment is [locale], which the export pre-renders for every locale.
    if (i === 0 || !isDynamic(template[i]) || segment === NATIVE_PLACEHOLDER) return segment;
    query.set(paramName(template[i]), decodeURIComponent(segment));
    rewritten = true;
    return NATIVE_PLACEHOLDER;
  });
  if (!rewritten) return href;

  const search = query.toString();
  return `/${nativeSegments.join('/')}/${search ? `?${search}` : ''}${hash}`;
}

/**
 * Whether an in-app path is part of the native bundle. Public pages left out of the
 * app (groups, meetups and news SEO pages, legal…) return false: they should open on the website.
 * Non-path hrefs (absolute URLs, anchors) also return true — they are not ours to map.
 */
export function isNativeRoute(href: string, templates: Template[] = NATIVE_ROUTES): boolean {
  if (!href.startsWith('/') || href.startsWith('//') || templates.length === 0) return true;
  const pathname = withLocalePrefix(href).split(/[?#]/)[0];
  return matchTemplate(pathname.split('/').filter(Boolean), templates) !== undefined;
}

/**
 * Resolves an href for the native app: bundled pages get their placeholder URL,
 * excluded public pages become absolute website URLs (Capacitor opens those in the
 * system browser).
 */
export function toNativeTarget(href: string, templates: Template[] = NATIVE_ROUTES): string {
  if (isNativeRoute(href, templates)) return toNativePath(href, templates);
  const site = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');
  const path = templates.length > 0 ? withLocalePrefix(href) : href;
  return site ? `${site}${path}` : path;
}

/** Native-aware version of an href; identity on the web. */
export function nativeHref(href: string): string {
  return isNativeBuild ? toNativeTarget(href) : href;
}

/**
 * Replaces placeholder route params with the real values carried in the query string.
 */
export function restoreNativeParams<T extends Record<string, string | string[]>>(
  params: T,
  searchParams: { get(name: string): string | null } | null
): T {
  if (!searchParams) return params;
  let changed = false;
  const restored: Record<string, string | string[]> = { ...params };
  for (const [key, value] of Object.entries(params)) {
    const real = value === NATIVE_PLACEHOLDER ? searchParams.get(key) : null;
    if (real) {
      restored[key] = real;
      changed = true;
    }
  }
  return changed ? (restored as T) : params;
}
