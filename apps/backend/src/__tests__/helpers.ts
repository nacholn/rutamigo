import { NextRequest } from 'next/server';
import type { AuthenticatedRequest, NextRouteContext } from '@/lib/middleware/withAuth';

/** Builds a request as a wrapped handler receives it (userId already set by withAuth). */
export function makeRequest(
  url: string,
  {
    method = 'GET',
    body,
    userId,
    headers,
  }: {
    method?: string;
    body?: unknown;
    userId?: string;
    headers?: Record<string, string>;
  } = {}
): AuthenticatedRequest {
  const request = new NextRequest(`http://localhost${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  }) as AuthenticatedRequest;
  if (userId) request.userId = userId;
  return request;
}

/** Route context as Next.js 15 passes it to exported handlers (params is a Promise). */
export const routeParams = (params: Record<string, string> = {}): NextRouteContext => ({
  params: Promise.resolve(params),
});

export const noParams: NextRouteContext = routeParams();

export const USER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';

export const municipalityRow = (overrides: Record<string, unknown> = {}) => ({
  id: '36057',
  name: 'Vigo',
  province_code: '36',
  province_name: 'Pontevedra',
  latitude: '42.231356',
  longitude: '-8.712447',
  ...overrides,
});

export const THIRD_USER_ID = '33333333-3333-4333-8333-333333333333';
export const REQUEST_ID = '44444444-4444-4444-8444-444444444444';

/** Bearer header for handlers wrapped in the real withAuth (getUser is mocked per test). */
export const authHeaders = { authorization: 'Bearer token', 'content-type': 'application/json' };

export interface FakeResult {
  rows?: unknown[];
  rowCount?: number;
}

/**
 * Fake `query` for vi.mocked(query) / a transaction client: `handler` answers each statement
 * by what it is (undefined → no rows). rowCount defaults to the number of rows.
 */
export function fakeDb(handler: (sql: string, params: unknown[]) => FakeResult | undefined) {
  return async (sql: string, params: unknown[] = []) => {
    const result = handler(sql, params) ?? {};
    const rows = result.rows ?? [];
    return { rows, rowCount: result.rowCount ?? rows.length } as never;
  };
}

/** A UserSummary row as USER_SUMMARY_COLUMNS selects it. */
export const summaryRow = (userId: string, name: string, overrides: Record<string, unknown> = {}) => ({
  user_id: userId,
  name,
  avatar_path_base: null,
  municipality_id: '36057',
  municipality_name: 'Vigo',
  province_name: 'Pontevedra',
  primary_sport: 'trail',
  ...overrides,
});

/**
 * Recipients of notify()'s bulk INSERTs, one positional row per recipient as the old one-row
 * INSERT took them: [userId, type, actorId, relatedType, relatedId, actionUrl, dataJson].
 */
export function notificationInserts(calls: [string, unknown[]][]): unknown[][] {
  return calls
    .filter(([sql]) => String(sql).includes('INSERT INTO notifications'))
    .flatMap(([, params]) => (params[0] as string[]).map((userId) => [userId, ...params.slice(1, 7)]));
}
