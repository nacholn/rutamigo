import { NextResponse } from 'next/server';
import type { ApiResponse } from '@rutamigo/config';

/** `{ success: true, data, message? }` */
export function ok<T>(data: T, status = 200, message?: string): NextResponse<ApiResponse<T>> {
  return NextResponse.json<ApiResponse<T>>(
    message ? { success: true, data, message } : { success: true, data },
    { status }
  );
}

/** `{ success: false, error, details? }`. Never pass internal error messages here. */
export function fail(error: string, status: number, details?: unknown): NextResponse<ApiResponse> {
  return NextResponse.json<ApiResponse>(
    details === undefined ? { success: false, error } : { success: false, error, details },
    { status }
  );
}

/** Reads a JSON object body; `null` when it is missing, malformed or not an object. */
export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as T) : null;
  } catch {
    return null;
  }
}
