import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { GET } from '@/app/api/webadmin/users/route';
import { PATCH } from '@/app/api/webadmin/users/[userId]/route';
import { containsPattern } from '@/lib/admin-users';
import { makeRequest, noParams, OTHER_USER_ID, routeParams, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const headers = { authorization: 'Bearer token', 'content-type': 'application/json' };

const userRow = {
  user_id: OTHER_USER_ID,
  email: 'luis@example.com',
  name: 'Luis',
  municipality_id: '36057',
  municipality_name: 'Vigo',
  province_name: 'Pontevedra',
  sports: ['trail'],
  is_admin: false,
  is_active: true,
  last_login_at: null,
  created_at: new Date('2026-11-02T08:00:00Z'),
  total: '41',
};

/** The caller is an active admin; other queries answer with `rows` / `rowCount`. */
function database({ rows = [userRow] as unknown[], rowCount = 1 } = {}) {
  mockedQuery.mockImplementation(async (sql: string) => {
    if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] } as never;
    if (sql.startsWith('SELECT is_admin')) return { rows: [{ is_admin: true, is_active: true }] } as never;
    return { rows, rowCount } as never;
  });
}

const listCall = () =>
  mockedQuery.mock.calls.find(([sql]) => String(sql).includes('COUNT(*) OVER ()'))!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
});

describe('GET /api/webadmin/users', () => {
  const call = (qs = '') => GET(makeRequest(`/api/webadmin/users?${qs}`, { headers }), noParams);

  it('lists users with pagination metadata', async () => {
    database();
    const res = await call('limit=10&offset=20');
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      items: [
        {
          userId: OTHER_USER_ID,
          email: 'luis@example.com',
          name: 'Luis',
          municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
          sports: ['trail'],
          isAdmin: false,
          isActive: true,
          lastLoginAt: null,
          createdAt: '2026-11-02T08:00:00.000Z',
        },
      ],
      total: 41,
      limit: 10,
      offset: 20,
    });
    expect(listCall()[1]).toEqual([null, null, 10, 20]);
  });

  it('searches literally and filters by status', async () => {
    database({ rows: [] });
    const res = await call('search=50%25_off&status=blocked');
    expect((await res.json()).data.total).toBe(0);
    expect(listCall()[1]).toEqual(['%50\\%\\_off%', false, 25, 0]);
  });

  it('rejects an unknown status', async () => {
    database();
    expect((await call('status=deleted')).status).toBe(400);
  });
});

describe('PATCH /api/webadmin/users/:userId', () => {
  const call = (userId: string, body: unknown) =>
    PATCH(makeRequest(`/api/webadmin/users/${userId}`, { method: 'PATCH', body, headers }), routeParams({ userId }));

  it('blocks an account', async () => {
    database();
    const res = await call(OTHER_USER_ID, { isActive: false });
    expect(res.status).toBe(200);
    expect(mockedQuery).toHaveBeenCalledWith(
      'UPDATE profiles SET is_active = $2 WHERE user_id = $1',
      [OTHER_USER_ID, false]
    );
  });

  it('does not let admins block themselves but lets them unblock', async () => {
    database();
    const res = await call(USER_ID, { isActive: false });
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ reason: 'self' });
    expect((await call(USER_ID, { isActive: true })).status).toBe(200);
  });

  it('validates the id and the body, and answers 404 for unknown users', async () => {
    database({ rowCount: 0 });
    expect((await call('abc', { isActive: false })).status).toBe(400);
    expect((await call(OTHER_USER_ID, { isActive: 'no' })).status).toBe(400);
    expect((await call(OTHER_USER_ID, { isActive: true })).status).toBe(404);
  });
});

describe('containsPattern', () => {
  it('escapes LIKE wildcards', () => {
    expect(containsPattern('a%b_c\\d')).toBe('%a\\%b\\_c\\\\d%');
  });
});
