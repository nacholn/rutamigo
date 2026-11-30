import {
  PUSH_MAX_DEVICES_PER_USER,
  PUSH_USER_AGENT_MAX_LENGTH,
  pushEndpointHost,
  type PushDevice,
  type PushDevicesResult,
  type PushSubscriptionErrorCode,
  type PushSubscriptionSaved,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { iso } from './users';

/**
 * Web Push devices of an account (push_subscriptions). See docs/features/FEATURE_PUSH.md.
 * The endpoint is the identity of a browser subscription (UNIQUE): subscribing it again
 * refreshes the keys, and from another account moves it there (shared device, sign out and in).
 */

export interface ParsedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
}

export type PushInputResult<T> =
  | { ok: true; value: T }
  | { ok: false; field: string; code: PushSubscriptionErrorCode };

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** Decoded byte length of a base64url string, or -1 when it is not one. */
function base64UrlBytes(value: unknown, maxChars: number): number {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxChars || !BASE64URL.test(value)) {
    return -1;
  }
  const chars = value.replace(/=+$/, '').length;
  if (chars % 4 === 1) return -1;
  return Math.floor((chars * 3) / 4);
}

function endpointError(endpoint: unknown): { field: string; code: PushSubscriptionErrorCode } | null {
  if (typeof endpoint !== 'string' || endpoint.trim() === '') return { field: 'endpoint', code: 'required' };
  if (endpoint.length > 2048) return { field: 'endpoint', code: 'too_long' };
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { field: 'endpoint', code: 'invalid' };
  }
  if (url.protocol !== 'https:') return { field: 'endpoint', code: 'invalid' };
  return pushEndpointHost(endpoint) ? null : { field: 'endpoint', code: 'not_allowed' };
}

/**
 * `{ endpoint, keys: { p256dh, auth }, userAgent? }` (PushSubscription.toJSON() + a UA):
 * endpoint https on an allowlisted push service (PUSH_SERVICE_HOSTS), p256dh = 65-byte P-256
 * public key, auth = 16-byte secret, both base64url. Without a userAgent the header is used.
 */
export function parsePushSubscription(
  body: Record<string, unknown>,
  headerUserAgent: string | null
): PushInputResult<ParsedPushSubscription> {
  const bad = endpointError(body.endpoint);
  if (bad) return { ok: false, ...bad };
  const keys = body.keys;
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return { ok: false, field: 'keys', code: 'required' };
  const { p256dh, auth } = keys as Record<string, unknown>;
  if (p256dh === undefined || p256dh === null || p256dh === '') return { ok: false, field: 'keys.p256dh', code: 'required' };
  if (base64UrlBytes(p256dh, 128) !== 65) return { ok: false, field: 'keys.p256dh', code: 'invalid' };
  if (auth === undefined || auth === null || auth === '') return { ok: false, field: 'keys.auth', code: 'required' };
  if (base64UrlBytes(auth, 64) !== 16) return { ok: false, field: 'keys.auth', code: 'invalid' };
  const ua = body.userAgent;
  if (ua !== undefined && ua !== null && typeof ua !== 'string') return { ok: false, field: 'userAgent', code: 'invalid' };
  const userAgent = (typeof ua === 'string' && ua.trim() ? ua : headerUserAgent ?? '').trim().slice(0, PUSH_USER_AGENT_MAX_LENGTH);
  return {
    ok: true,
    value: { endpoint: body.endpoint as string, p256dh: p256dh as string, auth: auth as string, userAgent: userAgent || null },
  };
}

/** `{ endpoint }` of DELETE: any non-empty string up to 2048 chars (nothing else can be stored). */
export function parseEndpoint(value: unknown): PushInputResult<string> {
  if (typeof value !== 'string' || value.trim() === '') return { ok: false, field: 'endpoint', code: 'required' };
  if (value.length > 2048) return { ok: false, field: 'endpoint', code: 'too_long' };
  return { ok: true, value };
}

interface PushDeviceRow {
  id: string;
  platform: PushDevice['platform'];
  endpoint: string;
  user_agent: string | null;
  created_at: Date;
  updated_at: Date;
  last_used_at: Date | null;
  last_send_success: boolean | null;
}

const DEVICE_COLUMNS = 'id, platform, endpoint, user_agent, created_at, updated_at, last_used_at, last_send_success';

function serviceOf(endpoint: string): string | null {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return null;
  }
}

function toPushDevice(row: PushDeviceRow, currentEndpoint: string | null): PushDevice {
  return {
    id: row.id,
    platform: row.platform,
    service: row.platform === 'web' ? serviceOf(row.endpoint) : null,
    userAgent: row.user_agent,
    createdAt: iso(row.created_at) as string,
    updatedAt: iso(row.updated_at) as string,
    lastUsedAt: iso(row.last_used_at),
    lastSendSuccess: row.last_send_success,
    current: currentEndpoint !== null && row.endpoint === currentEndpoint,
  };
}

/**
 * Upsert by endpoint in one statement: new keys, owner = the caller (moves it from another
 * account), last send result reset. Also drops the caller's least recently updated devices
 * beyond PUSH_MAX_DEVICES_PER_USER. Throws on a missing profile (FK, code 23503).
 */
const UPSERT_SQL = `WITH pruned AS (
  DELETE FROM push_subscriptions
  WHERE user_id = $1 AND endpoint <> $2
    AND id NOT IN (
      SELECT id FROM push_subscriptions
      WHERE user_id = $1 AND endpoint <> $2
      ORDER BY updated_at DESC, id DESC
      LIMIT $6::int - 1)
)
INSERT INTO push_subscriptions (user_id, platform, endpoint, p256dh, auth, user_agent)
VALUES ($1, 'web', $2, $3, $4, $5)
ON CONFLICT (endpoint) DO UPDATE
SET user_id = EXCLUDED.user_id,
    platform = 'web',
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    user_agent = EXCLUDED.user_agent,
    last_send_success = NULL,
    updated_at = NOW()
RETURNING ${DEVICE_COLUMNS}, (xmax = 0) AS created`;

export async function savePushSubscription(
  userId: string,
  input: ParsedPushSubscription,
  db: Queryable = { query }
): Promise<PushSubscriptionSaved> {
  const result = await db.query<PushDeviceRow & { created: boolean }>(UPSERT_SQL, [
    userId,
    input.endpoint,
    input.p256dh,
    input.auth,
    input.userAgent,
    PUSH_MAX_DEVICES_PER_USER,
  ]);
  const row = result.rows[0];
  return { device: toPushDevice(row, input.endpoint), created: row.created === true };
}

/** Removes this endpoint if it is the caller's. Idempotent. */
export async function deletePushSubscription(userId: string, endpoint: string, db: Queryable = { query }): Promise<boolean> {
  const result = await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, userId]);
  return (result.rowCount ?? 0) > 0;
}

/** The caller's devices, most recently updated first; `current` marks `currentEndpoint`. */
export async function listPushDevices(
  userId: string,
  currentEndpoint: string | null,
  db: Queryable = { query }
): Promise<PushDevicesResult> {
  const result = await db.query<PushDeviceRow>(
    `SELECT ${DEVICE_COLUMNS} FROM push_subscriptions WHERE user_id = $1 ORDER BY updated_at DESC, id DESC LIMIT $2`,
    [userId, PUSH_MAX_DEVICES_PER_USER]
  );
  const devices = result.rows.map((row) => toPushDevice(row, currentEndpoint));
  return { count: devices.length, devices };
}

/** A Postgres foreign-key violation (the caller has no profile yet). */
export const isForeignKeyViolation = (error: unknown): boolean =>
  !!error && typeof error === 'object' && (error as { code?: unknown }).code === '23503';
