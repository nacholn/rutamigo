import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, getSession, isAuthenticated, logout, saveSession } from '@/lib/auth';
import { adminApi } from '@/lib/api';

const session = (expiresInSeconds: number) => ({
  access_token: 'access',
  refresh_token: 'refresh',
  expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
  user: { id: 'u1', email: 'admin@rutamigo.com' },
});

describe('admin session', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('stores, reads and clears the session', () => {
    expect(isAuthenticated()).toBe(false);
    saveSession(session(3600));
    expect(getSession()?.user?.email).toBe('admin@rutamigo.com');
    expect(isAuthenticated()).toBe(true);
    logout();
    expect(getSession()).toBeNull();
  });

  it('refreshes the token when it is about to expire', async () => {
    saveSession(session(60));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { ...session(3600), access_token: 'new' } }), {
        status: 200,
      })
    );
    expect(await getAccessToken()).toBe('new');
    expect(fetchMock).toHaveBeenCalledWith('/api/webadmin/auth/refresh', expect.anything());
  });

  it('adminApi sends the bearer token and unwraps the envelope', async () => {
    saveSession(session(3600));
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ success: true, data: [1, 2] }), { status: 200 }));
    const res = await adminApi<number[]>('/api/webadmin/sports');
    expect(res).toEqual({ ok: true, data: [1, 2], message: undefined });
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get('Authorization')).toBe('Bearer access');
  });
});
