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
