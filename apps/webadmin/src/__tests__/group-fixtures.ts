import { expect, vi } from 'vitest';
import { saveSession } from '@/lib/auth';

/** Signed-in admin for page tests. */
export function signIn() {
  localStorage.clear();
  saveSession({
    access_token: 'a',
    refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'me', email: 'admin@rutamigo.com' },
  });
}

export const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ success: true, data }), { status });
export const fail = (error: string, status: number, details?: unknown) =>
  new Response(JSON.stringify({ success: false, error, details }), { status });

export const page = (items: unknown[]) => ({ items, total: items.length, limit: 25, offset: 0 });

type Handler = (url: string, init: RequestInit | undefined) => Response | undefined;

/**
 * fetch mock routed by URL and method. Handlers run in order; the first that returns a
 * Response wins. Unmatched calls get an empty success (`[]`), so incidental requests such as
 * the sports catalogue never break a test.
 */
export function mockFetch(...handlers: Handler[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    for (const handler of handlers) {
      const response = handler(url, init);
      if (response) return response;
    }
    return ok([]);
  });
}

/** Calls made to `fetch` as [url, method, parsed body]. */
export function calls(fetchMock: ReturnType<typeof mockFetch>) {
  return fetchMock.mock.calls.map(([input, init]) => {
    const url = typeof input === 'string' ? input : String(input);
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    return { url, method: init?.method ?? 'GET', body };
  });
}

/** Handler for `method` + URL pattern; `respond` builds a fresh Response on every call. */
export const route =
  (method: string, pattern: RegExp, respond: (url: string, init: RequestInit | undefined) => Response): Handler =>
  (url, init) =>
    (init?.method ?? 'GET') === method && pattern.test(url) ? respond(url, init) : undefined;

export const suggestion = (overrides: Record<string, unknown> = {}) => ({
  id: 's1',
  name: 'Trail Vigo',
  description: 'Salidas los sábados',
  sports: ['trail', 'running'],
  type: 'local',
  municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
  status: 'pending',
  adminNote: null,
  createdGroup: null,
  reviewedAt: null,
  createdAt: '2026-11-20T08:00:00.000Z',
  user: { userId: 'u1', name: 'Ana', email: 'ana@example.com' },
  reviewedBy: null,
  ...overrides,
});

export const group = (overrides: Record<string, unknown> = {}) => ({
  id: 'g1',
  slug: 'trail-vigo',
  name: 'Trail Vigo',
  type: 'local',
  visibility: 'public',
  joinPolicy: 'open',
  municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
  sports: [{ sport: 'trail', levels: [], disciplines: [], isPrimary: true }],
  memberCount: 3,
  mainImagePathBase: null,
  membership: null,
  distanceKm: null,
  description: null,
  websiteUrl: null,
  instagramUrl: null,
  maxMeetupParticipants: 49,
  attendanceEnabled: true,
  sexes: null,
  showJoinConfirmation: 'ask',
  createdAt: '2026-11-20T08:00:00.000Z',
  isActive: true,
  metaDescription: null,
  owner: { userId: 'u1', name: 'Ana', email: 'ana@example.com' },
  createdBy: 'me',
  updatedAt: '2026-11-20T08:00:00.000Z',
  ...overrides,
});

export const member = (overrides: Record<string, unknown> = {}) => ({
  userId: 'u2',
  name: 'Luis',
  email: 'luis@example.com',
  role: 'member',
  status: 'active',
  isActive: true,
  joinedAt: '2026-11-21T08:00:00.000Z',
  requestedAt: null,
  ...overrides,
});

/** Every request a page made went to /api/webadmin/* (the admin panel's only API tier). */
export function expectOnlyWebadminCalls() {
  const fetchMock = globalThis.fetch as unknown as { mock?: { calls: [RequestInfo | URL, RequestInit?][] } };
  for (const [input] of fetchMock.mock?.calls ?? []) {
    expect(String(input)).toMatch(/^\/api\/webadmin\//);
  }
}
