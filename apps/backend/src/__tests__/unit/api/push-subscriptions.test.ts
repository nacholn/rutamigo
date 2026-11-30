import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUSH_MAX_DEVICES_PER_USER, pushEndpointHost } from '@rutamigo/config';
import { DELETE, GET, PUT } from '@/app/api/private/push-subscriptions/route';
import { fakeDb, makeRequest, noParams, OTHER_USER_ID, USER_ID, type FakeResult } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
vi.mock('@/lib/middleware/withAuth', () => ({ withAuth: <T>(h: T) => h }));
import { query } from '@/lib/db';

const mockedQuery = vi.mocked(query);
const DEVICE_ID = '77777777-7777-4777-8777-777777777777';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc:APA91bExample';
// 65-byte uncompressed P-256 point and 16-byte auth secret, base64url (as browsers send them).
const P256DH = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url');
const AUTH = Buffer.alloc(16, 3).toString('base64url');
const validBody = (overrides: Record<string, unknown> = {}) => ({
  endpoint: ENDPOINT,
  keys: { p256dh: P256DH, auth: AUTH },
  userAgent: 'Mozilla/5.0 Test',
  ...overrides,
});

let answer: (sql: string, params: unknown[]) => FakeResult | undefined;
const deviceRow = (overrides: Record<string, unknown> = {}) => ({
  id: DEVICE_ID,
  platform: 'web',
  endpoint: ENDPOINT,
  user_agent: 'Mozilla/5.0 Test',
  created_at: new Date('2026-11-29T10:00:00Z'),
  updated_at: new Date('2026-11-29T10:00:00Z'),
  last_used_at: null,
  last_send_success: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  answer = () => undefined;
  mockedQuery.mockImplementation(fakeDb((sql, params) => answer(sql, params)));
});

const put = (body: unknown, headers: Record<string, string> = {}) =>
  PUT(makeRequest('/api/private/push-subscriptions', { method: 'PUT', body, userId: USER_ID, headers }), noParams);

describe('push endpoint allowlist', () => {
  it.each([
    ['https://fcm.googleapis.com/fcm/send/x', 'fcm.googleapis.com'],
    ['https://updates.push.services.mozilla.com/wpush/v2/x', 'updates.push.services.mozilla.com'],
    ['https://web.push.apple.com/QH8', 'web.push.apple.com'],
    ['https://api.push.apple.com/3/device/x', 'api.push.apple.com'],
    ['https://wns2-par02p.notify.windows.com/w/?token=x', 'wns2-par02p.notify.windows.com'],
  ])('accepts %s', (endpoint, host) => {
    expect(pushEndpointHost(endpoint)).toBe(host);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/x', // not https
    'https://evil.example.com/fcm.googleapis.com', // host not allowlisted
    'https://fcm.googleapis.com.evil.com/x', // suffix trick
    'https://push.apple.com/x', // bare parent of a wildcard entry
    'https://evilpush.apple.com/x', // not a subdomain of .push.apple.com
    'https://user:pw@fcm.googleapis.com/x', // credentials
    'https://fcm.googleapis.com:8443/x', // explicit port
    'https://localhost/x',
    'https://169.254.169.254/latest',
    'not a url',
    `https://fcm.googleapis.com/${'x'.repeat(2100)}`,
  ])('rejects %s', (endpoint) => {
    expect(pushEndpointHost(endpoint)).toBeNull();
  });
});

describe('PUT /api/private/push-subscriptions', () => {
  it('upserts by endpoint with the caller as owner and every value as a parameter (201 when new)', async () => {
    answer = (sql) => (sql.includes('INSERT INTO push_subscriptions') ? { rows: [{ ...deviceRow(), created: true }] } : undefined);
    const res = await put(validBody());
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      data: {
        created: true,
        device: {
          id: DEVICE_ID,
          platform: 'web',
          service: 'fcm.googleapis.com',
          userAgent: 'Mozilla/5.0 Test',
          createdAt: '2026-11-29T10:00:00.000Z',
          updatedAt: '2026-11-29T10:00:00.000Z',
          lastUsedAt: null,
          lastSendSuccess: null,
          current: true,
        },
      },
    });
    expect(JSON.stringify(body)).not.toContain(P256DH);
    expect(JSON.stringify(body)).not.toContain('APA91');
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(params).toEqual([USER_ID, ENDPOINT, P256DH, AUTH, 'Mozilla/5.0 Test', PUSH_MAX_DEVICES_PER_USER]);
    expect(sql).not.toContain(ENDPOINT);
    expect(sql).not.toContain(P256DH);
  });

  it('moves an endpoint that belonged to another account to the caller (ON CONFLICT sets user_id), 200 when it existed', async () => {
    answer = (sql) => (sql.includes('INSERT INTO push_subscriptions') ? { rows: [{ ...deviceRow(), created: false }] } : undefined);
    const res = await put(validBody());
    expect(res.status).toBe(200);
    expect((await res.json()).data.created).toBe(false);
    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('ON CONFLICT (endpoint) DO UPDATE');
    expect(sql).toContain('SET user_id = EXCLUDED.user_id');
    expect(sql).toContain('last_send_success = NULL');
    // The caller id always comes from the token, never from the body.
    await put(validBody({ userId: OTHER_USER_ID }));
    expect(mockedQuery.mock.calls[1][1]?.[0]).toBe(USER_ID);
  });

  it('caps the devices per account in the same statement', async () => {
    answer = () => ({ rows: [{ ...deviceRow(), created: true }] });
    await put(validBody());
    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('DELETE FROM push_subscriptions');
    expect(sql).toContain('LIMIT $6::int - 1');
  });

  it('falls back to the User-Agent header and truncates it', async () => {
    answer = () => ({ rows: [{ ...deviceRow(), created: true }] });
    await put(validBody({ userAgent: undefined }), { 'user-agent': `UA ${'x'.repeat(600)}` });
    const ua = mockedQuery.mock.calls[0][1]?.[4] as string;
    expect(ua.startsWith('UA ')).toBe(true);
    expect(ua).toHaveLength(512);
  });

  it.each([
    [{ endpoint: undefined }, 'endpoint', 'required'],
    [{ endpoint: 42 }, 'endpoint', 'required'],
    [{ endpoint: 'nope' }, 'endpoint', 'invalid'],
    [{ endpoint: 'http://fcm.googleapis.com/fcm/send/x' }, 'endpoint', 'invalid'],
    [{ endpoint: 'https://attacker.example.com/push' }, 'endpoint', 'not_allowed'],
    [{ endpoint: `https://fcm.googleapis.com/${'x'.repeat(2100)}` }, 'endpoint', 'too_long'],
    [{ keys: undefined }, 'keys', 'required'],
    [{ keys: [] }, 'keys', 'required'],
    [{ keys: { auth: AUTH } }, 'keys.p256dh', 'required'],
    [{ keys: { p256dh: 'not base64!', auth: AUTH } }, 'keys.p256dh', 'invalid'],
    [{ keys: { p256dh: Buffer.alloc(33, 1).toString('base64url'), auth: AUTH } }, 'keys.p256dh', 'invalid'],
    [{ keys: { p256dh: P256DH } }, 'keys.auth', 'required'],
    [{ keys: { p256dh: P256DH, auth: Buffer.alloc(8).toString('base64url') } }, 'keys.auth', 'invalid'],
    [{ userAgent: 12 }, 'userAgent', 'invalid'],
  ])('400 for %j', async (overrides, field, code) => {
    const res = await put(validBody(overrides));
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field, code });
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('400 for a missing or non-object JSON body', async () => {
    expect((await put('not json')).status).toBe(400);
    expect((await put([1, 2])).status).toBe(400);
  });

  it('403 no_profile when the account has no profile yet (FK violation)', async () => {
    answer = () => {
      throw Object.assign(new Error('insert or update violates foreign key constraint'), { code: '23503' });
    };
    const res = await put(validBody());
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });
  });

  it('500 without internals on a database error', async () => {
    answer = () => {
      throw new Error('relation push_subscriptions does not exist');
    };
    const res = await put(validBody());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('relation');
  });
});

describe('DELETE /api/private/push-subscriptions', () => {
  const del = (body: unknown) =>
    DELETE(makeRequest('/api/private/push-subscriptions', { method: 'DELETE', body, userId: USER_ID }), noParams);

  it('deletes only the caller’s endpoint', async () => {
    answer = () => ({ rowCount: 1 });
    const res = await del({ endpoint: ENDPOINT });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ deleted: true });
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toBe('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2');
    expect(params).toEqual([ENDPOINT, USER_ID]);
  });

  it('is idempotent: an unknown (or someone else’s) endpoint gives deleted: false', async () => {
    answer = () => ({ rowCount: 0 });
    const res = await del({ endpoint: ENDPOINT });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ deleted: false });
  });

  it('400 without an endpoint', async () => {
    expect((await del({})).status).toBe(400);
    expect((await del({ endpoint: '' })).status).toBe(400);
    expect((await del('x')).status).toBe(400);
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('GET /api/private/push-subscriptions', () => {
  const get = (qs = '') => GET(makeRequest(`/api/private/push-subscriptions${qs}`, { userId: USER_ID }), noParams);

  it('lists my devices without keys or endpoints and marks this browser', async () => {
    answer = () => ({
      rows: [deviceRow(), deviceRow({ id: 'other', endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/z' })],
    });
    const res = await get(`?endpoint=${encodeURIComponent(ENDPOINT)}`);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.count).toBe(2);
    expect(data.devices.map((d: { current: boolean; service: string }) => [d.current, d.service])).toEqual([
      [true, 'fcm.googleapis.com'],
      [false, 'updates.push.services.mozilla.com'],
    ]);
    expect(JSON.stringify(data)).not.toContain('wpush');
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toContain('WHERE user_id = $1');
    expect(sql).not.toContain('p256dh');
    expect(params).toEqual([USER_ID, PUSH_MAX_DEVICES_PER_USER]);
  });

  it('400 for an empty endpoint filter', async () => {
    expect((await get('?endpoint=')).status).toBe(400);
  });
});
