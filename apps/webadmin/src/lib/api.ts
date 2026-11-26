import type { ApiResponse } from '@rutamigo/config';
import { authenticatedFetch } from './auth';

export type AdminResult<T> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; status: number; details?: unknown };

/**
 * The admin panel may ONLY call /api/webadmin/* (enforced by the path type).
 * If an endpoint is missing, add it to the backend under /api/webadmin with withAdmin.
 */
export async function adminApi<T>(
  path: `/api/webadmin/${string}`,
  init: RequestInit & { json?: unknown } = {}
): Promise<AdminResult<T>> {
  const { json, ...rest } = init;
  try {
    const response = await authenticatedFetch(path, {
      ...rest,
      body: json === undefined ? rest.body : JSON.stringify(json),
    });
    const body = (await response.json().catch(() => null)) as ApiResponse<T> | null;
    if (response.ok && body?.success) {
      return { ok: true, data: body.data as T, message: body.message };
    }
    return {
      ok: false,
      error: body?.error || `HTTP ${response.status}`,
      status: response.status,
      details: body?.details,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Network error', status: 0 };
  }
}
