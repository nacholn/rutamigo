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
 * fetch with the Supabase access token (supabase-js refreshes it before it expires). On a 401
 * it refreshes the session once and retries. null when there is no session.
 */
async function authorizedFetch(path: string, init: RequestInit): Promise<Response | null> {
  const auth = getSupabase().auth;
  const {
    data: { session },
  } = await auth.getSession();
  if (!session) return null;

  let response = await fetch(path, withBearer(init, session.access_token));
  if (response.status === 401) {
    const { data } = await auth.refreshSession();
    if (!data.session) return null;
    response = await fetch(path, withBearer(init, data.session.access_token));
  }
  return response;
}

/**
 * /api/private/* — sends the Supabase access token, refreshing and retrying once on a 401.
 * Private pages use only this (and privateDownload for files).
 */
export async function privateApi<T>(
  path: `/api/private/${string}`,
  init: RequestInit & { json?: unknown } = {}
): Promise<ApiResult<T>> {
  try {
    const response = await authorizedFetch(path, jsonInit(init));
    if (!response) return NO_SESSION;
    return await parseApiResponse<T>(response);
  } catch {
    return NETWORK_ERROR;
  }
}

/** A file from a private endpoint that answers with the file itself, not the ok() envelope. */
export type DownloadResult =
  | { ok: true; blob: Blob; filename: string | null; status: number }
  | { ok: false; error: string; status: number; details?: unknown };

/** `filename` of a Content-Disposition header (`filename*=UTF-8''…` first), or null. */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // Malformed encoding: fall back to the plain filename.
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}

/**
 * GET of a private file download (GET /api/private/me/export), with the same token handling
 * as privateApi. Errors still come in the envelope, so they are parsed like privateApi's.
 */
export async function privateDownload(path: `/api/private/${string}`): Promise<DownloadResult> {
  try {
    const response = await authorizedFetch(path, {});
    if (!response) return NO_SESSION;
    if (!response.ok) {
      const failed = await parseApiResponse<never>(response);
      return failed.ok ? { ok: false, error: 'unknown', status: response.status } : failed;
    }
    const blob = await response.blob();
    return {
      ok: true,
      blob,
      filename: filenameFromDisposition(response.headers.get('Content-Disposition')),
      status: response.status,
    };
  } catch {
    return NETWORK_ERROR;
  }
}
