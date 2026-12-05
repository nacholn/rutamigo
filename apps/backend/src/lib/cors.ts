import { isNativeAppOrigin } from './native-origins';

/**
 * Decides the Access-Control-Allow-Origin value for a request origin.
 * - '*' in the list allows everything (development only).
 * - Exact matches from NEXT_PUBLIC_ALLOWED_ORIGINS and NEXT_PUBLIC_APP_URL.
 * - Any https subdomain of DOMAIN (api., admin., www.) in production.
 * - The native app WebView origins (native-origins.ts).
 * Returns null when the origin is not allowed.
 */
export function resolveAllowedOrigin(
  requestOrigin: string | null,
  allowedOrigins: string[],
  domain = ''
): string | null {
  if (allowedOrigins.includes('*')) return '*';
  if (!requestOrigin) return null;
  if (allowedOrigins.includes(requestOrigin)) return requestOrigin;
  if (isNativeAppOrigin(requestOrigin)) return requestOrigin;

  if (domain) {
    try {
      const { protocol, hostname } = new URL(requestOrigin);
      if (protocol === 'https:' && (hostname === domain || hostname.endsWith(`.${domain}`))) {
        return requestOrigin;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function getAllowedOriginsFromEnv(): string[] {
  const list = (process.env.NEXT_PUBLIC_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl && !list.includes(appUrl)) list.push(appUrl);
  return list;
}
