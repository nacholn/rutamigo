import type { ApiResponse } from '@rutamigo/config';
import { getSupabase } from './supabase';

/** Result of an API call. `error` is the backend error string or 'network'. */
export type ApiResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; status: number; details?: unknown };

export async function parseApiResponse<T>(response: Response): Promise<ApiResult<T>> {
  let body: ApiResponse<T> | null = null;
  try {
    body = (await response.json()) as ApiResponse<T>;
  } catch {
    body = null;
  }

  if (response.ok && body?.success) {
    return { ok: true, data: body.data as T, status: response.status };
  }
  return {
    ok: false,
    error: body?.error || 'unknown',
    status: response.status,
    details: body?.details,
  };
}

const NETWORK_ERROR = { ok: false as const, error: 'network', status: 0 };

const jsonInit = (init: RequestInit & { json?: unknown }): RequestInit => {
  const { json, ...rest } = init;
  if (json === undefined) return rest;
  const headers = new Headers(rest.headers);
  headers.set('Content-Type', 'application/json');
  return { ...rest, headers, body: JSON.stringify(json) };
};

/** /api/public/* — no token. Public pages may ONLY call this tier (enforced by the path type). */
export async function publicApi<T>(
  path: `/api/public/${string}`,
  init: RequestInit & { json?: unknown } = {}
): Promise<ApiResult<T>> {
  try {
    return await parseApiResponse<T>(await fetch(path, jsonInit(init)));
  } catch {
    return NETWORK_ERROR;
  }
}

const NO_SESSION = { ok: false as const, error: 'no_session', status: 401 };

const withBearer = (init: RequestInit, token: string): RequestInit => {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return { ...init, headers };
};

/**
 * /api/private/* — sends the Supabase access token (supabase-js refreshes it before it
 * expires). On a 401 it refreshes the session once and retries. Private pages use only this.
 */
export async function privateApi<T>(
  path: `/api/private/${string}`,
  init: RequestInit & { json?: unknown } = {}
): Promise<ApiResult<T>> {
  try {
    const auth = getSupabase().auth;
    const {
      data: { session },
    } = await auth.getSession();
    if (!session) return NO_SESSION;

    const request = jsonInit(init);
    let response = await fetch(path, withBearer(request, session.access_token));

    if (response.status === 401) {
      const { data } = await auth.refreshSession();
      if (!data.session) return NO_SESSION;
      response = await fetch(path, withBearer(request, data.session.access_token));
    }
    return await parseApiResponse<T>(response);
  } catch {
    return NETWORK_ERROR;
  }
}
