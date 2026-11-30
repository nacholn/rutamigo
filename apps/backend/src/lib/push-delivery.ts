import webpush from 'web-push';
import {
  NOTIFICATION_DEFAULTS,
  PUSH_DELIVERY,
  PUSH_MAX_ATTEMPTS,
  PUSH_OUTBOX_RETENTION,
  PUSH_RETRY_BACKOFF_SECONDS,
  isNotificationType,
  type PushPayload,
  type PushUrgency,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { env } from './env';
import { pushUrl, renderPushText } from './push-text';

/**
 * Web Push delivery (Block 7b), run by the worker job `push-send`. notify() only queues rows in
 * push_outbox (same statement as the notification); this claims due rows in batches, renders
 * the text in the recipient's locale from the notification row as it is NOW (a collapsed row
 * says "3 messages"), and sends to every web device of the recipient. See FEATURE_PUSH.md.
 *
 * Per device: 2xx ok · 404/410 the subscription is gone → deleted · 429/5xx/network → retried
 * with backoff (only on those devices) up to PUSH_MAX_ATTEMPTS · other 4xx failed for good.
 * Queries per batch, whatever its size: 1 claim (with the unread counts and devices) + at most
 * 3 bulk writes (deleted devices, device results, outbox results).
 */

export interface PushSubscriptionTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushSendOptions {
  TTL: number;
  urgency: PushUrgency;
  /** Replaces a still-undelivered push with the same topic on the push service. */
  topic: string;
  vapidDetails: { subject: string; publicKey: string; privateKey: string };
  timeout: number;
}

/** web-push's sendNotification signature (injectable for tests). Rejects with a statusCode on HTTP errors. */
export type PushSender = (
  subscription: PushSubscriptionTarget,
  payload: string,
  options: PushSendOptions
) => Promise<{ statusCode: number }>;

const defaultSender: PushSender = (subscription, payload, options) =>
  webpush.sendNotification(subscription, payload, options);

export const PUSH_BATCH_SIZE = 200;
export const PUSH_CONCURRENCY = 10;
/** A claimed row is due again after this if the worker dies mid-send. */
export const PUSH_CLAIM_LEASE_SECONDS = 300;
/** HTTP timeout per send. */
export const PUSH_SEND_TIMEOUT_MS = 10_000;

/** Topic header (≤ 32 URL-safe chars): the notification uuid without dashes. */
export const pushTopic = (notificationId: string) => notificationId.replace(/-/g, '').slice(0, 32);

/** Seconds before retry after the N-th failed attempt (1-based). */
export const retryDelaySeconds = (attempts: number) =>
  PUSH_RETRY_BACKOFF_SECONDS[Math.min(Math.max(attempts, 1), PUSH_RETRY_BACKOFF_SECONDS.length) - 1];

interface DeviceJson {
  id: string;
  endpoint: string;
  p256dh: string | null;
  auth: string | null;
}

interface ClaimedRow {
  id: string;
  user_id: string;
  notification_id: string;
  attempts: number;
  payload: Record<string, unknown> | null;
  type: string;
  data: Record<string, unknown> | null;
  action_url: string | null;
  is_read: boolean;
  locale: string | null;
  is_active: boolean;
  push_pref: boolean | null;
  actor_name: string | null;
  unread: number;
  devices: DeviceJson[] | null;
}

/**
 * Claims up to $2 due rows (SKIP LOCKED: safe with several workers), bumps `attempts` and leases
 * them ($3 s), and returns everything needed to send in the same statement: the notification as
 * it is now, the recipient's locale / status / stored push preference, the actor's name (only
 * while active), the unread count (badge) and the web devices.
 */
const CLAIM_SQL = `WITH due AS (
  SELECT id FROM push_outbox
  WHERE next_attempt_at IS NOT NULL AND next_attempt_at <= $1::timestamptz
  ORDER BY next_attempt_at
  LIMIT $2
  FOR UPDATE SKIP LOCKED
),
claimed AS (
  UPDATE push_outbox o
  SET attempts = o.attempts + 1,
      next_attempt_at = $1::timestamptz + make_interval(secs => $3::int)
  FROM due
  WHERE o.id = due.id
  RETURNING o.id, o.user_id, o.notification_id, o.attempts, o.payload
)
SELECT c.id, c.user_id, c.notification_id, c.attempts, c.payload,
       n.type, n.data, n.action_url, n.is_read,
       p.locale, p.is_active,
       CASE WHEN jsonb_typeof(p.notification_preferences -> n.type -> 'push') = 'boolean'
            THEN (p.notification_preferences -> n.type ->> 'push')::boolean END AS push_pref,
       CASE WHEN a.is_active THEN a.name END AS actor_name,
       (SELECT COUNT(*)::int FROM notifications u WHERE u.user_id = c.user_id AND NOT u.is_read) AS unread,
       (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
        FROM push_subscriptions s
        WHERE s.user_id = c.user_id AND s.platform = 'web') AS devices
FROM claimed c
JOIN notifications n ON n.id = c.notification_id
JOIN profiles p ON p.user_id = c.user_id
LEFT JOIN profiles a ON a.user_id = n.actor_id`;

type DeviceOutcome = 'ok' | 'gone' | 'retry' | 'failed';

/** What a send result means for the device. */
export function classifySendError(error: unknown): { outcome: DeviceOutcome; status: string } {
  const code = (error as { statusCode?: unknown } | null)?.statusCode;
  if (typeof code !== 'number') return { outcome: 'retry', status: 'network' };
  if (code === 404 || code === 410) return { outcome: 'gone', status: String(code) };
  if (code === 429 || code >= 500) return { outcome: 'retry', status: String(code) };
  return { outcome: 'failed', status: String(code) };
}

/** Runs `fn` over `items` with at most `limit` in flight. */
async function forEachLimit<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(lanes);
}

export interface PushBatchSummary {
  claimed: number;
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
  devicesRemoved: number;
}

interface OutboxUpdate {
  id: string;
  next: string | null;
  sent: string | null;
  error: string | null;
  payload: Record<string, unknown>;
}

export interface DeliverOptions {
  db?: Queryable;
  sender?: PushSender;
  batchSize?: number;
  concurrency?: number;
  signal?: AbortSignal;
  /** Stop starting new batches after this long (the job's timeout is shorter than its interval). */
  budgetMs?: number;
  vapid?: { subject: string; publicKey: string; privateKey: string };
}

const emptySummary = (): PushBatchSummary => ({
  claimed: 0,
  sent: 0,
  skipped: 0,
  retrying: 0,
  failed: 0,
  devicesRemoved: 0,
});

/** One batch: claim, send, write the results. */
export async function sendPushBatch(now: Date, options: DeliverOptions = {}): Promise<PushBatchSummary> {
  const db = options.db ?? { query };
  const sender = options.sender ?? defaultSender;
  const vapid = options.vapid ?? {
    subject: env.vapidSubject,
    publicKey: env.vapidPublicKey,
    privateKey: env.vapidPrivateKey,
  };
  const summary = emptySummary();
  const nowIso = now.toISOString();

  const claimed = await db.query<ClaimedRow>(CLAIM_SQL, [
    nowIso,
    options.batchSize ?? PUSH_BATCH_SIZE,
    PUSH_CLAIM_LEASE_SECONDS,
  ]);
  summary.claimed = claimed.rows.length;
  if (claimed.rows.length === 0) return summary;

  const updates: OutboxUpdate[] = [];
  const removed = new Set<string>();
  const deviceResults = new Map<string, boolean>();
  const jobs: { row: ClaimedRow; device: DeviceJson; body: string; options: PushSendOptions; results: Map<string, { outcome: DeviceOutcome; status: string }> }[] = [];
  const perRow: { row: ClaimedRow; payload: PushPayload; results: Map<string, { outcome: DeviceOutcome; status: string }> }[] = [];

  for (const row of claimed.rows) {
    const finish = (error: string) => {
      summary.skipped += 1;
      updates.push({ id: row.id, next: null, sent: null, error, payload: row.payload ?? {} });
    };
    if (!isNotificationType(row.type)) {
      finish('skipped: unknown_type');
      continue;
    }
    const wantsPush = row.push_pref ?? NOTIFICATION_DEFAULTS[row.type].push;
    if (!row.is_active) {
      finish('skipped: inactive');
      continue;
    }
    if (!wantsPush) {
      finish('skipped: push_off');
      continue;
    }
    if (row.is_read) {
      finish('skipped: read');
      continue;
    }
    const retryIds = Array.isArray(row.payload?.retrySubscriptionIds)
      ? new Set((row.payload?.retrySubscriptionIds as unknown[]).filter((v): v is string => typeof v === 'string'))
      : null;
    const devices = (row.devices ?? []).filter(
      (d) => d.p256dh && d.auth && (retryIds === null || retryIds.has(d.id))
    );
    if (devices.length === 0) {
      finish('skipped: no_devices');
      continue;
    }

    const text = renderPushText({ type: row.type, data: row.data, actorName: row.actor_name, locale: row.locale });
    const payload: PushPayload = {
      notificationId: row.notification_id,
      type: row.type,
      title: text.title,
      body: text.body,
      url: pushUrl(row.action_url, row.locale),
      badgeCount: Math.max(0, Number(row.unread) || 0),
    };
    const delivery = PUSH_DELIVERY[row.type];
    const sendOptions: PushSendOptions = {
      TTL: delivery.ttlSeconds,
      urgency: delivery.urgency,
      topic: pushTopic(row.notification_id),
      vapidDetails: vapid,
      timeout: PUSH_SEND_TIMEOUT_MS,
    };
    const body = JSON.stringify(payload);
    const results = new Map<string, { outcome: DeviceOutcome; status: string }>();
    perRow.push({ row, payload, results });
    for (const device of devices) jobs.push({ row, device, body, options: sendOptions, results });
  }

  await forEachLimit(jobs, options.concurrency ?? PUSH_CONCURRENCY, async (job) => {
    try {
      await sender(
        { endpoint: job.device.endpoint, keys: { p256dh: job.device.p256dh as string, auth: job.device.auth as string } },
        job.body,
        job.options
      );
      job.results.set(job.device.id, { outcome: 'ok', status: 'ok' });
    } catch (error) {
      job.results.set(job.device.id, classifySendError(error));
    }
  });

  for (const { row, payload, results } of perRow) {
    const retry: string[] = [];
    const problems: string[] = [];
    let anyOk = false;
    for (const [deviceId, result] of results) {
      if (result.outcome === 'ok') {
        anyOk = true;
        deviceResults.set(deviceId, true);
      } else if (result.outcome === 'gone') {
        removed.add(deviceId);
      } else {
        problems.push(result.status);
        if (result.outcome === 'retry') retry.push(deviceId);
        else deviceResults.set(deviceId, false);
      }
    }
    const error = problems.length ? [...new Set(problems)].join(',') : null;
    if (retry.length > 0 && row.attempts < PUSH_MAX_ATTEMPTS) {
      summary.retrying += 1;
      updates.push({
        id: row.id,
        next: new Date(now.getTime() + retryDelaySeconds(row.attempts) * 1000).toISOString(),
        sent: anyOk ? nowIso : null,
        error: `retry: ${error}`,
        payload: { ...payload, retrySubscriptionIds: retry },
      });
      continue;
    }
    for (const deviceId of retry) deviceResults.set(deviceId, false);
    if (anyOk) summary.sent += 1;
    else summary.failed += 1;
    updates.push({
      id: row.id,
      next: null,
      sent: anyOk ? nowIso : null,
      // Every device gone (404/410, now deleted) = nothing delivered, nothing to report but that.
      error: error === null ? (anyOk ? null : 'gone') : retry.length > 0 ? `gave up: ${error}` : `failed: ${error}`,
      payload: { ...payload },
    });
  }

  if (removed.size > 0) {
    await db.query('DELETE FROM push_subscriptions WHERE id = ANY($1::uuid[])', [[...removed]]);
    summary.devicesRemoved = removed.size;
  }
  if (deviceResults.size > 0) {
    await db.query(
      `UPDATE push_subscriptions s
       SET last_send_success = v.ok,
           last_used_at = CASE WHEN v.ok THEN $3::timestamptz ELSE s.last_used_at END
       FROM unnest($1::uuid[], $2::boolean[]) AS v(id, ok)
       WHERE s.id = v.id`,
      [[...deviceResults.keys()], [...deviceResults.values()], nowIso]
    );
  }
  await db.query(
    `UPDATE push_outbox o
     SET next_attempt_at = v.next,
         sent_at = COALESCE(o.sent_at, v.sent),
         error = v.error,
         payload = v.payload
     FROM unnest($1::uuid[], $2::timestamptz[], $3::timestamptz[], $4::text[], $5::jsonb[])
          AS v(id, next, sent, error, payload)
     WHERE o.id = v.id`,
    [
      updates.map((u) => u.id),
      updates.map((u) => u.next),
      updates.map((u) => u.sent),
      updates.map((u) => u.error),
      updates.map((u) => JSON.stringify(u.payload)),
    ]
  );
  return summary;
}

/**
 * Batches until the queue is drained, the signal aborts or the time budget is spent.
 * Returns the summed counts and how many batches ran.
 */
export async function deliverPendingPushes(
  now: Date,
  options: DeliverOptions = {}
): Promise<PushBatchSummary & { batches: number }> {
  const total = { ...emptySummary(), batches: 0 };
  const batchSize = options.batchSize ?? PUSH_BATCH_SIZE;
  const started = Date.now();
  for (;;) {
    if (options.signal?.aborted) return total;
    // Later batches advance `now` by the time spent (a long drain keeps the backoff honest).
    const batch = await sendPushBatch(new Date(now.getTime() + (Date.now() - started)), options);
    total.batches += 1;
    for (const key of Object.keys(batch) as (keyof PushBatchSummary)[]) total[key] += batch[key];
    if (batch.claimed < batchSize) return total;
    if (options.budgetMs !== undefined && Date.now() - started >= options.budgetMs) return total;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const PUSH_PRUNE_BATCH_SIZE = 5000;

/**
 * Deletes finished outbox rows older than PUSH_OUTBOX_RETENTION.doneDays and pending ones older
 * than pendingDays (stuck: their push would be stale anyway), in batches.
 */
export async function prunePushOutbox(
  now: Date,
  db: Queryable = { query },
  batchSize = PUSH_PRUNE_BATCH_SIZE
): Promise<number> {
  const doneBefore = new Date(now.getTime() - PUSH_OUTBOX_RETENTION.doneDays * DAY_MS).toISOString();
  const pendingBefore = new Date(now.getTime() - PUSH_OUTBOX_RETENTION.pendingDays * DAY_MS).toISOString();
  let total = 0;
  for (;;) {
    const result = await db.query(
      `DELETE FROM push_outbox WHERE id IN (
         SELECT id FROM push_outbox
         WHERE (next_attempt_at IS NULL AND created_at < $1::timestamptz)
            OR (next_attempt_at IS NOT NULL AND created_at < $2::timestamptz)
         LIMIT $3)`,
      [doneBefore, pendingBefore, batchSize]
    );
    const deleted = result.rowCount ?? 0;
    total += deleted;
    if (deleted < batchSize) return total;
  }
}
