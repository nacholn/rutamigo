import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/middleware/withAuth';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { query } from '@/lib/db';
import { makeRequest, noParams, routeParams, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const handler = vi.fn(async (req: { userId?: string }) =>
  NextResponse.json({ success: true, data: req.userId })
);

const authed = (token = 'good-token') =>
  makeRequest('/api/private/x', { headers: { authorization: `Bearer ${token}` } });

describe('withAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [] } as never);
  });

  it('rejects a request without a bearer token with 401', async () => {
    const res = await withAuth(handler)(makeRequest('/api/private/x'), noParams);
    expect(res.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it('rejects an invalid token with 401', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    const res = await withAuth(handler)(authed('bad'), noParams);
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
  });

  it('passes the verified user id to the handler', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID, email: 'a@b.com' } }, error: null });
    const res = await withAuth(handler)(authed(), noParams);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toBe(USER_ID);
    expect(getUser).toHaveBeenCalledWith('good-token');
  });

  it('resolves Next 15 params (a Promise) before calling the handler', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    await withAuth(handler)(authed(), routeParams({ id: 'abc' }));
    expect(handler).toHaveBeenCalledWith(expect.anything(), { params: { id: 'abc' } });
  });

  it('records the activity day in the same throttled statement as last_seen_at', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    await withAuth(handler)(authed(), noParams);
    const activity = mockedQuery.mock.calls.find(([sql]) => String(sql).includes('user_activity_days'));
    expect(activity?.[1]).toEqual([USER_ID]);
    const sql = String(activity?.[0]);
    expect(sql).toContain("last_seen_at < NOW() - INTERVAL '5 minutes'");
    expect(sql).toContain("SELECT user_id, (NOW() AT TIME ZONE 'Europe/Madrid')::date FROM touched");
    expect(sql).toContain('ON CONFLICT DO NOTHING');
    expect(mockedQuery.mock.calls.filter(([s]) => String(s).includes('UPDATE profiles'))).toHaveLength(1);
  });

  it('still answers when the activity update fails', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockedQuery.mockRejectedValue(new Error('db down'));
    const res = await withAuth(handler)(authed(), noParams);
    expect(res.status).toBe(200);
  });

  it('rejects a blocked account with 403 (reason: blocked)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockedQuery.mockResolvedValueOnce({ rows: [{ is_active: false }] } as never);
    const res = await withAuth(handler)(authed(), noParams);
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'blocked' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('rejects a deleted account with 403 (reason: account_deleted)', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ is_active: false }] } as never)
      .mockResolvedValueOnce({ rows: [{ deleted: true }] } as never);
    const res = await withAuth(handler)(authed(), noParams);
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'account_deleted' });
    expect(handler).not.toHaveBeenCalled();
    expect(String(mockedQuery.mock.calls[1][0])).toContain('deleted_at IS NOT NULL');
    expect(mockedQuery.mock.calls[1][1]).toEqual([USER_ID]);
  });

  it('never looks up the deletion of an active account (one query)', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockedQuery.mockResolvedValue({ rows: [{ is_active: true }] } as never);
    expect((await withAuth(handler)(authed(), noParams)).status).toBe(200);
    expect(mockedQuery.mock.calls.some(([s]) => String(s).includes('deleted_at'))).toBe(false);
  });

  it('lets in a user whose profile does not exist yet (registration in progress)', async () => {
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockedQuery.mockResolvedValueOnce({ rows: [] } as never);
    expect((await withAuth(handler)(authed(), noParams)).status).toBe(200);
  });
});

describe('withAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  });

  const adminCheck = (row: Record<string, boolean> | undefined) => {
    mockedQuery.mockImplementation(
      async (sql: string) =>
        (sql.includes('SELECT is_admin') ? { rows: row ? [row] : [] } : { rows: [] }) as never
    );
  };

  it('returns 403 for a user who is not admin', async () => {
    adminCheck({ is_admin: false, is_active: true });
    const res = await withAdmin(handler)(authed(), noParams);
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns 403 for a blocked admin', async () => {
    adminCheck({ is_admin: true, is_active: false });
    const res = await withAdmin(handler)(authed(), noParams);
    expect(res.status).toBe(403);
  });

  it('returns 403 when there is no profile', async () => {
    adminCheck(undefined);
    const res = await withAdmin(handler)(authed(), noParams);
    expect(res.status).toBe(403);
  });

  it('lets an active admin through', async () => {
    adminCheck({ is_admin: true, is_active: true });
    const res = await withAdmin(handler)(authed(), noParams);
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('still requires a token', async () => {
    const res = await withAdmin(handler)(makeRequest('/api/webadmin/x'), noParams);
    expect(res.status).toBe(401);
  });
});
