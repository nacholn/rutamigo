import { beforeEach, describe, expect, it, vi } from 'vitest';
import { privateApi } from '@/lib/api';
import { authErrorKey } from '@/lib/auth';
import { accountDestination } from '@/hooks/useAccountRedirect';
import { INVALID_PACE_DRAFT, profileErrorFromApi, profileErrorKey } from '@/lib/profile-form';
import { parseProfileSports } from '@rutamigo/config';

const getSession = vi.fn();
const refreshSession = vi.fn();
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession, refreshSession } }),
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('privateApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    getSession.mockReset();
    refreshSession.mockReset();
  });

  it('sends the access token and unwraps the envelope', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'abc' } } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(200, { success: true, data: { id: 1 } }));

    const res = await privateApi<{ id: number }>('/api/private/me', { method: 'PATCH', json: { name: 'Ana' } });

    expect(res).toEqual({ ok: true, data: { id: 1 }, status: 200 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/private/me');
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer abc');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(init?.body).toBe('{"name":"Ana"}');
  });

  it('refreshes the session once on a 401 and retries', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'old' } } });
    refreshSession.mockResolvedValue({ data: { session: { access_token: 'new' } } });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(401, { success: false, error: 'expired' }))
      .mockResolvedValueOnce(json(200, { success: true, data: 'ok' }));

    const res = await privateApi('/api/private/me');
    expect(res.ok).toBe(true);
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer new');
  });

  it('does not call the API without a session, and keeps error details', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    expect(await privateApi('/api/private/me')).toMatchObject({ ok: false, error: 'no_session', status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();

    getSession.mockResolvedValue({ data: { session: { access_token: 'abc' } } });
    fetchMock.mockResolvedValue(json(404, { success: false, error: 'Profile not found', details: { reason: 'no_profile' } }));
    expect(await privateApi('/api/private/me')).toEqual({
      ok: false,
      error: 'Profile not found',
      status: 404,
      details: { reason: 'no_profile' },
    });
  });

  it('answers network when fetch throws', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'abc' } } });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await privateApi('/api/private/me')).toMatchObject({ ok: false, error: 'network' });
  });
});

describe('authErrorKey', () => {
  it('maps Supabase error codes and statuses to translation keys', () => {
    expect(authErrorKey({ code: 'invalid_credentials', status: 400 })).toBe('invalidCredentials');
    expect(authErrorKey({ code: 'email_not_confirmed' })).toBe('emailNotConfirmed');
    expect(authErrorKey({ code: 'otp_expired' })).toBe('linkExpired');
    expect(authErrorKey({ status: 429 })).toBe('rateLimited');
    expect(authErrorKey({ name: 'AuthRetryableFetchError', status: 0 })).toBe('network');
    expect(authErrorKey({ code: 'something_new', status: 500 })).toBe('generic');
    expect(authErrorKey(null)).toBe('generic');
  });
});

describe('accountDestination', () => {
  const ctx = { locale: 'es', pathname: '/es/private/profile', next: null };

  it('moves signed-in users off the guest pages', () => {
    expect(accountDestination('guest', 'ready', ctx)).toBe('/es/private');
    expect(accountDestination('guest', 'ready', { ...ctx, next: '/es/private/profile' })).toBe('/es/private/profile');
    expect(accountDestination('guest', 'ready', { ...ctx, next: 'https://evil.com' })).toBe('/es/private');
    expect(accountDestination('guest', 'needsOnboarding', ctx)).toBe('/es/onboarding');
    expect(accountDestination('guest', 'signedOut', ctx)).toBeNull();
    expect(accountDestination('guest', 'blocked', ctx)).toBeNull();
  });

  it('guards the private pages and the onboarding', () => {
    expect(accountDestination('private', 'signedOut', ctx)).toBe('/es/login?next=%2Fes%2Fprivate%2Fprofile');
    expect(accountDestination('private', 'blocked', ctx)).toBe('/es/login?reason=blocked');
    expect(accountDestination('private', 'needsOnboarding', ctx)).toBe('/es/onboarding');
    expect(accountDestination('private', 'ready', ctx)).toBeNull();
    expect(accountDestination('onboarding', 'ready', ctx)).toBe('/es/private');
    expect(accountDestination('onboarding', 'needsOnboarding', ctx)).toBeNull();
  });

  it('waits while loading', () => {
    for (const page of ['guest', 'onboarding', 'private'] as const) {
      expect(accountDestination(page, 'loading', ctx)).toBeNull();
    }
  });
});

describe('profile form helpers', () => {
  it('reads field errors from API details and ignores anything else', () => {
    expect(profileErrorFromApi({ field: 'sports', code: 'pace', index: 1 })).toEqual({
      field: 'sports',
      code: 'pace',
      index: 1,
    });
    expect(profileErrorFromApi({ reason: 'no_profile' })).toBeNull();
    expect(profileErrorFromApi({ field: 'is_admin', code: 'invalid' })).toBeNull();
    expect(profileErrorFromApi(undefined)).toBeNull();
  });

  it('picks a specific message where the generic one would be vague', () => {
    expect(profileErrorKey({ field: 'sports', code: 'required' })).toBe('errors.sportsRequired');
    expect(profileErrorKey({ field: 'municipalityId', code: 'invalid' })).toBe('errors.municipalityRequired');
    expect(profileErrorKey({ field: 'name', code: 'too_short' })).toBe('errors.too_short');
  });

  it('makes an unreadable pace draft fail the shared validation', () => {
    const result = parseProfileSports([
      { sport: 'running', level: 'beginner', disciplines: [], paceSecPerKm: INVALID_PACE_DRAFT },
    ]);
    expect(result).toMatchObject({ ok: false, code: 'pace', index: 0 });
  });
});
