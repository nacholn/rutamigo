import type { ApiResponse } from '@rutamigo/config';

/**
 * Server-side reads of /api/public/* (SSR / ISR of public pages). Same backend the /api rewrite
 * points to (next.config.js): INTERNAL_API_URL in Docker (container to container), otherwise
 * NEXT_PUBLIC_API_URL. Never import this from a client component.
 */
export const apiBase = (): string =>
  (process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export type PublicFetch<T> = { ok: true; data: T } | { ok: false; status: number };

/**
 * GET of a public endpoint with ISR caching (`revalidate` seconds). Never throws: a network
 * error, a timeout or a bad body is `{ ok: false }`, so the page decides how to degrade.
 */
export async function fetchPublic<T>(
  path: `/api/public/${string}`,
  { revalidate, timeoutMs = 3000 }: { revalidate: number; timeoutMs?: number }
): Promise<PublicFetch<T>> {
  try {
    const res = await fetch(`${apiBase()}${path}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const body = (await res.json()) as ApiResponse<T>;
    return body.success && body.data !== undefined && body.data !== null
      ? { ok: true, data: body.data as T }
      : { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
