import { isNativeBuild } from './native-path';

/**
 * Paths the web app reaches through its own origin: /api/* (Next.js rewrite to the backend)
 * and /uploads/* (photos and GPX tracks, docs/deployment/STATIC_FILES.md).
 * Local static assets (public/images/*, public/icons/*) are NOT included: they ship inside
 * the native bundle.
 */
const BACKEND_PATH = /^\/(api|uploads)\//;

/**
 * Resolves a backend path for the current runtime.
 * - Web: returns the relative path unchanged (same origin).
 * - Native app (static export, no rewrites, origin https://localhost or
 *   capacitor://localhost): prefixes the website origin (NEXT_PUBLIC_APP_URL), which serves
 *   /api and /uploads exactly as it does for the web app. NEXT_PUBLIC_NATIVE_API_BASE
 *   overrides it. The backend allows the app origins in CORS (apps/backend/src/lib/native-origins.ts).
 */
export function apiUrl(path: string, native: boolean = isNativeBuild): string {
  if (!native || !BACKEND_PATH.test(path)) return path;
  const base = (
    process.env.NEXT_PUBLIC_NATIVE_API_BASE ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    ''
  ).replace(/\/+$/, '');
  return `${base}${path}`;
}

/**
 * Website URL of an uploaded file (/uploads/files/… GPX tracks) that the system browser can
 * open, or null when the link is not an upload. The WebView cannot save downloads itself.
 */
export function nativeUploadUrl(href: string | null | undefined): string | null {
  if (!href || !href.startsWith('/uploads/')) return null;
  return apiUrl(href, true);
}

/** `srcSet` with every /uploads URL resolved like apiUrl (photos in the native app). */
export function apiSrcSet(srcSet: string, native: boolean = isNativeBuild): string {
  if (!native) return srcSet;
  return srcSet
    .split(',')
    .map((entry) => entry.trim().replace(/^\S+/,(url) => apiUrl(url, true)))
    .join(', ');
}
