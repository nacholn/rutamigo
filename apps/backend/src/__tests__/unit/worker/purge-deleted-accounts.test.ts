import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { deleteSupabaseUser, purgeDeletedAccounts, supabaseConfigured } from '@/lib/account-purge';
import { defaultJobs } from '@/worker/jobs';
import { createLogger } from '@/worker/logger';
import { fakeDb, OTHER_USER_ID, THIRD_USER_ID, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const deleteUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { admin: { deleteUser } } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };
const NOW = new Date('2026-12-04T03:10:00Z');

/** Deleted profiles older than 30 days, served in batches; purged ones disappear. */
let pending: string[];
let profileDeleteCount: number;

beforeEach(() => {
  vi.clearAllMocks();
  pending = [];
  profileDeleteCount = 1;
  mockedQuery.mockImplementation(
    fakeDb((sql, params) => {
      if (sql.includes('/* purge:candidates */')) {
        const seen = params[2] as string[];
        const limit = params[3] as number;
        return { rows: pending.filter((id) => !seen.includes(id)).slice(0, limit).map((user_id) => ({ user_id })) };
      }
      return undefined;
    })
  );
  client.query.mockImplementation(
    fakeDb((sql, params) => {
      if (sql.includes('/* purge:profile */')) {
        pending = pending.filter((id) => id !== params[0]);
        return { rowCount: profileDeleteCount };
      }
      return undefined;
    })
  );
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
  deleteUser.mockResolvedValue({ data: {}, error: null });
});

describe('purgeDeletedAccounts', () => {
  it('deletes the auth user, blanks their messages and deletes the profile, in batches', async () => {
    pending = [USER_ID, OTHER_USER_ID, THIRD_USER_ID];
    const summary = await purgeDeletedAccounts(NOW, { configured: true, batchSize: 2 });
    expect(summary).toEqual({ candidates: 3, purged: 3, authMissing: 0, failed: 0 });
    expect(deleteUser.mock.calls.map(([id]) => id)).toEqual([USER_ID, OTHER_USER_ID, THIRD_USER_ID]);

    const [candidatesSql, candidatesParams] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(candidatesSql).toContain('deleted_at IS NOT NULL');
    expect(candidatesSql).toContain('deleted_at < $1::timestamptz - make_interval(days => $2::int)');
    expect(candidatesParams).toEqual([NOW.toISOString(), 30, [], 2]);

    const purgeCalls = client.query.mock.calls as [string, unknown[]][];
    const messages = purgeCalls.filter(([sql]) => sql.includes('/* purge:messages */'));
    expect(messages).toHaveLength(3);
    expect(messages[0][0]).toContain('SET body = NULL, image_path_base = NULL');
    expect(messages[0][1]).toEqual([USER_ID]);
    const profiles = purgeCalls.filter(([sql]) => sql.includes('/* purge:profile */'));
    expect(profiles[0][0]).toContain('deleted_at IS NOT NULL'); // never a live profile
    expect(profiles.map(([, p]) => p[0])).toEqual([USER_ID, OTHER_USER_ID, THIRD_USER_ID]);
  });

  it('treats an auth user that is already gone as done (idempotent after a half-finished run)', async () => {
    pending = [USER_ID];
    deleteUser.mockResolvedValue({ data: null, error: { status: 404, code: 'user_not_found', message: 'User not found' } });
    expect(await purgeDeletedAccounts(NOW, { configured: true })).toEqual({
      candidates: 1,
      purged: 1,
      authMissing: 1,
      failed: 0,
    });
  });

  it('keeps the profile when Supabase fails, retries it on the next run and never loops', async () => {
    pending = [USER_ID, OTHER_USER_ID];
    deleteUser.mockImplementation(async (id: string) =>
      id === USER_ID ? { data: null, error: { status: 500, message: 'secret upstream detail' } } : { data: {}, error: null }
    );
    const onError = vi.fn();
    const summary = await purgeDeletedAccounts(NOW, { configured: true, batchSize: 1, onError });
    expect(summary).toEqual({ candidates: 2, purged: 1, authMissing: 0, failed: 1 });
    expect(pending).toEqual([USER_ID]);
    expect(onError).toHaveBeenCalledWith(USER_ID, expect.any(Error));
    expect((onError.mock.calls[0][1] as Error).message).not.toContain('secret');

    // Next run: Supabase works again.
    deleteUser.mockResolvedValue({ data: {}, error: null });
    expect(await purgeDeletedAccounts(NOW, { configured: true })).toMatchObject({ purged: 1, failed: 0 });
    expect(pending).toEqual([]);
  });

  it('counts nothing as purged when the profile was already gone', async () => {
    pending = [USER_ID];
    profileDeleteCount = 0;
    expect(await purgeDeletedAccounts(NOW, { configured: true })).toEqual({
      candidates: 1,
      purged: 0,
      authMissing: 0,
      failed: 0,
    });
  });

  it('stops between people when the run is aborted', async () => {
    pending = [USER_ID, OTHER_USER_ID];
    const controller = new AbortController();
    deleteUser.mockImplementation(async () => {
      controller.abort();
      return { data: {}, error: null };
    });
    const summary = await purgeDeletedAccounts(NOW, { configured: true, signal: controller.signal });
    expect(summary).toMatchObject({ purged: 1 });
    expect(deleteUser).toHaveBeenCalledTimes(1);
  });

  it('does nothing without Supabase credentials', async () => {
    pending = [USER_ID];
    expect(await purgeDeletedAccounts(NOW, { configured: false })).toEqual({ skipped: 'not_configured' });
    expect(mockedQuery).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('reads the Supabase configuration from the environment', () => {
    expect(supabaseConfigured({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' })).toBe(true);
    expect(supabaseConfigured({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' })).toBe(false);
    expect(supabaseConfigured({})).toBe(false);
  });

  it('deleteSupabaseUser maps the admin API answer', async () => {
    await expect(deleteSupabaseUser(USER_ID)).resolves.toBe('deleted');
    expect(deleteUser).toHaveBeenCalledWith(USER_ID);
    deleteUser.mockResolvedValue({ data: null, error: { status: 404 } });
    await expect(deleteSupabaseUser(USER_ID)).resolves.toBe('missing');
    deleteUser.mockResolvedValue({ data: null, error: { status: 503 } });
    await expect(deleteSupabaseUser(USER_ID)).rejects.toThrow('status 503');
  });
});

describe('purge-deleted-accounts job', () => {
  const job = () => {
    const found = defaultJobs().find((j) => j.name === 'purge-deleted-accounts');
    if (!found) throw new Error('not registered');
    return found;
  };
  const ctx = (lines: string[]) => ({
    now: NOW,
    signal: new AbortController().signal,
    workerId: 'w1',
    logger: createLogger({}, { stdout: (l) => lines.push(l), stderr: (l) => lines.push(l) }),
  });

  it('runs daily at 04:10 Madrid and returns the summary', async () => {
    expect(job().schedule).toEqual({ kind: 'daily', at: '04:10', timeZone: 'Europe/Madrid' });
    const env = { ...process.env };
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
    try {
      pending = [USER_ID];
      const lines: string[] = [];
      await expect(job().run(ctx(lines))).resolves.toEqual({ candidates: 1, purged: 1, authMissing: 0, failed: 0 });
    } finally {
      process.env = env;
    }
  });

  it('logs failures per person and skips (with a warning) without Supabase keys', async () => {
    const env = { ...process.env };
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
    try {
      pending = [USER_ID];
      deleteUser.mockResolvedValue({ data: null, error: { status: 500 } });
      const lines: string[] = [];
      await expect(job().run(ctx(lines))).resolves.toMatchObject({ failed: 1 });
      expect(lines.map((l) => JSON.parse(l))).toContainEqual(
        expect.objectContaining({ level: 'error', msg: 'account purge failed', userId: USER_ID })
      );

      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      const warn: string[] = [];
      await expect(job().run(ctx(warn))).resolves.toEqual({ skipped: 'not_configured' });
      expect(JSON.parse(warn[0])).toMatchObject({ level: 'warn' });
    } finally {
      process.env = env;
    }
  });
});
