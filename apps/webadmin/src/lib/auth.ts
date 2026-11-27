/**
 * Admin session (Supabase tokens obtained through /api/webadmin/auth/login).
 * The admin panel only ever talks to /api/webadmin/*.
 */

export interface AdminSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user?: { id: string; email: string };
}

export const SESSION_KEY = 'ra_admin_session';
const REFRESH_MARGIN_SECONDS = 5 * 60;

export function getSession(): AdminSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as AdminSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: AdminSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage blocked: the admin will have to sign in again on reload.
  }
}

export function logout(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing stored.
  }
}

/** A session exists and its refresh token can still renew it. */
export function isAuthenticated(): boolean {
  const session = getSession();
  return Boolean(session?.access_token && session.refresh_token);
}

/** Exchanges the refresh token for a new session; logs out when it is no longer valid. */
export async function refreshAccessToken(): Promise<string | null> {
  const session = getSession();
  if (!session?.refresh_token) return null;

  try {
    const response = await fetch('/api/webadmin/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    const body = await response.json().catch(() => null);

    if (!response.ok || !body?.success) {
      if (response.status === 401 || response.status === 403) logout();
      return null;
    }

    saveSession(body.data as AdminSession);
    return body.data.access_token as string;
  } catch (error) {
    console.error('[AdminAuth] Refresh failed:', error);
    return null;
  }
}

/** Current access token, refreshed first when it expires in under 5 minutes. */
export async function getAccessToken(): Promise<string | null> {
  const session = getSession();
  if (!session?.access_token) return null;

  const now = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - now < REFRESH_MARGIN_SECONDS) {
    return refreshAccessToken();
  }
  return session.access_token;
}

/** fetch with the admin bearer token; on a 401 refreshes once and retries. */
export async function authenticatedFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  if (!token) throw new Error('No valid session');

  const withToken = (accessToken: string): RequestInit => {
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    // FormData (image uploads) must keep the multipart boundary the browser adds itself.
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return { ...options, headers };
  };

  const response = await fetch(url, withToken(token));
  if (response.status !== 401) return response;

  const refreshed = await refreshAccessToken();
  return refreshed ? fetch(url, withToken(refreshed)) : response;
}
