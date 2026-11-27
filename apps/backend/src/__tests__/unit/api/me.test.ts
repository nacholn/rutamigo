import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET, PATCH, POST } from '@/app/api/private/me/route';
import { makeRequest, municipalityRow, noParams, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

const profileRow = {
  id: 'p1',
  user_id: USER_ID,
  email: 'ana@example.com',
  name: 'Ana',
  bio: null,
  avatar_path_base: null,
  locale: 'es',
  is_admin: false,
  is_active: true,
  last_login_at: null,
  created_at: new Date('2026-11-01T10:00:00Z'),
  updated_at: new Date('2026-11-01T10:00:00Z'),
  municipality: municipalityRow(),
  sports: [
    {
      sport: 'running',
      level: 'intermediate',
      discipline_slugs: ['road'],
      pace_sec_per_km: 330,
      attributes: {},
      is_primary: true,
    },
  ],
};

/** Answers each query by what it is (the order of the auth bookkeeping does not matter). */
function database({
  profile = profileRow as unknown,
  municipality = true,
  activeSports = ['running', 'trail', 'trekking'],
  blocked = false,
} = {}) {
  mockedQuery.mockImplementation(async (sql: string) => {
    if (sql.startsWith('SELECT is_active FROM profiles')) {
      return { rows: blocked ? [{ is_active: false }] : [] } as never;
    }
    if (sql.includes('FROM municipalities WHERE id = $1') && !sql.includes('p.municipality_id')) {
      return { rows: municipality ? [municipalityRow()] : [] } as never;
    }
    if (sql.includes('FROM sports WHERE is_active')) {
      return { rows: activeSports.map((slug) => ({ slug })) } as never;
    }
    if (sql.includes('FROM profiles p')) return { rows: profile ? [profile] : [] } as never;
    return { rows: [], rowCount: 0 } as never;
  });
}

const authed = (method: string, body?: unknown) =>
  makeRequest('/api/private/me', {
    method,
    body,
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
  });

const onboarding = {
  name: '  Ana  ',
  municipalityId: '36057',
  locale: 'gl',
  sports: [{ sport: 'running', level: 'intermediate', disciplines: ['road'], paceSecPerKm: 330 }],
  acceptTerms: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({
    data: { user: { id: USER_ID, email: 'Ana@Example.com' } },
    error: null,
  });
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
  client.query.mockResolvedValue({ rows: [{ id: 'p1' }], rowCount: 1 });
});

describe('GET /api/private/me', () => {
  it('returns the profile in camelCase', async () => {
    database();
    const res = await GET(authed('GET'), noParams);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      userId: USER_ID,
      municipality: { id: '36057', name: 'Vigo' },
      sports: [{ sport: 'running', paceSecPerKm: 330, isPrimary: true }],
    });
  });

  it('answers 404 no_profile before the onboarding', async () => {
    database({ profile: null });
    const res = await GET(authed('GET'), noParams);
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });
  });
});

describe('POST /api/private/me', () => {
  it('rejects an invalid field with its code, before touching the database', async () => {
    database();
    const res = await POST(authed('POST', onboarding), noParams);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'locale', code: 'invalid' });
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('creates the profile and its sports with the email from the token', async () => {
    database();
    const res = await POST(authed('POST', { ...onboarding, locale: 'en' }), noParams);
    expect(res.status).toBe(201);
    expect((await res.json()).data.name).toBe('Ana');

    const [insertSql, insertParams] = client.query.mock.calls[0];
    expect(insertSql).toContain('INSERT INTO profiles');
    expect(insertSql).toContain('ON CONFLICT (user_id) DO NOTHING');
    expect(insertParams).toEqual([USER_ID, 'ana@example.com', 'Ana', null, '36057', 'en']);

    const sportInsert = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO profile_sports')
    );
    expect(sportInsert?.[1]).toEqual([USER_ID, 'running', 'intermediate', ['road'], 330, '{}', true]);
  });

  it('answers 409 when the profile already exists', async () => {
    database();
    client.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const res = await POST(authed('POST', { ...onboarding, locale: 'es' }), noParams);
    expect(res.status).toBe(409);
    expect((await res.json()).details).toEqual({ reason: 'profile_exists' });
  });

  it('rejects an unknown town and an inactive sport', async () => {
    database({ municipality: false });
    let res = await POST(authed('POST', { ...onboarding, locale: 'es' }), noParams);
    expect((await res.json()).details).toEqual({ field: 'municipalityId', code: 'invalid' });

    database({ activeSports: ['trail'] });
    res = await POST(authed('POST', { ...onboarding, locale: 'es' }), noParams);
    expect((await res.json()).details).toEqual({ field: 'sports', code: 'invalid', index: 0 });
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('rejects a malformed body and a blocked account', async () => {
    database();
    expect((await POST(authed('POST', 'not json'), noParams)).status).toBe(400);

    database({ blocked: true });
    const res = await POST(authed('POST', { ...onboarding, locale: 'es' }), noParams);
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/private/me', () => {
  it('updates only the given columns, never anything outside the whitelist', async () => {
    database();
    const res = await PATCH(authed('PATCH', { name: 'Ana López', is_admin: true }), noParams);
    expect(res.status).toBe(200);
    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toBe('UPDATE profiles SET name = $2 WHERE user_id = $1 RETURNING id');
    expect(params).toEqual([USER_ID, 'Ana López']);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('replaces the sports list', async () => {
    database();
    const sports = [{ sport: 'trekking', level: 'advanced', disciplines: ['mountain'] }];
    const res = await PATCH(authed('PATCH', { sports }), noParams);
    expect(res.status).toBe(200);
    const sqls = client.query.mock.calls.map(([sql]) => String(sql));
    expect(sqls[0]).toContain('FOR UPDATE');
    expect(sqls[1]).toContain('DELETE FROM profile_sports');
    expect(client.query.mock.calls[2][1]).toEqual([USER_ID, 'trekking', 'advanced', ['mountain'], null, '{}', true]);
  });

  it('answers 400 when there is nothing to update and 404 without profile', async () => {
    database();
    expect((await PATCH(authed('PATCH', { foo: 1 }), noParams)).status).toBe(400);

    client.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const res = await PATCH(authed('PATCH', { bio: 'Corro por el Castro' }), noParams);
    expect(res.status).toBe(404);
  });
});
