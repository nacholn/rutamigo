/**
 * Same rules as apps/backend/src/lib/cors.ts (resolveAllowedOrigin), copied because the
 * realtime service cannot import the backend. Keep both in sync:
 * - '*' in the list allows everything (development only).
 * - Exact matches from NEXT_PUBLIC_ALLOWED_ORIGINS and NEXT_PUBLIC_APP_URL.
 * - Any https subdomain of DOMAIN (api., admin., www.).
 * - The native app WebView origins (apps/backend/src/lib/native-origins.ts).
 */
export const NATIVE_APP_ORIGINS: readonly string[] = ['https://localhost', 'capacitor://localhost'];

export function isOriginAllowed(
  requestOrigin: string | undefined,
  allowedOrigins: string[],
  domain = ''
): boolean {
  if (allowedOrigins.includes('*')) return true;
  // Non-browser clients (health checks, tests) send no Origin. They still need a valid token:
  // CORS is a browser protection, authentication is not affected.
  if (!requestOrigin) return true;
  if (allowedOrigins.includes(requestOrigin)) return true;
  if (NATIVE_APP_ORIGINS.includes(requestOrigin)) return true;

  if (domain) {
    try {
      const { protocol, hostname } = new URL(requestOrigin);
      return protocol === 'https:' && (hostname === domain || hostname.endsWith(`.${domain}`));
    } catch {
      return false;
    }
  }
  return false;
}
