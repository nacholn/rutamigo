import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PushPayload } from '@rutamigo/config';

/**
 * Web Push queue end to end on a real PostgreSQL (migrations applied): notify() → push_outbox
 * (preferences, devices, quiet collapse, one pending row per notification) → sendPushBatch with
 * a fake sender (no network) → device pruning; and the subscription upsert moving an endpoint.
 * Skipped unless PUSH_DB_URL is set, e.g. (PowerShell):
 *   $env:PUSH_DB_URL='postgres://postgres:postgres@localhost:5434/rutamigo_db'; npx vitest run src/__tests__/integration
 * Every profile it creates (and so every row hanging from them) is deleted afterwards. Use a dev
 * database: sendPushBatch claims every due push_outbox row, and the fake sender accepts them all.
 */
const DB_URL = process.env.PUSH_DB_URL;

const ACTOR = randomUUID();
const WANTS = randomUUID(); // push on (default), one device, English
const OFF = randomUUID(); // push off for friend_request, one device
const NO_DEVICE = randomUUID(); // push on, no device
const USERS = [ACTOR, WANTS, OFF, NO_DEVICE];
const key = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 9)]).toString('base64url');
const auth = Buffer.alloc(16, 1).toString('base64url');
const endpointOf = (id: string) => `https://fcm.googleapis.com/fcm/send/test-${id}`;

type Db = typeof import('@/lib/db');
type Notifications = typeof import('@/lib/notifications');
type Delivery = typeof import('@/lib/push-delivery');
type Subscriptions = typeof import('@/lib/push-subscriptions');
let db: Db;
let notifications: Notifications;
let delivery: Delivery;
let subscriptions: Subscriptions;

const outboxOf = async (userId: string) =>
  (
    await db.query<{ notification_id: string; next_attempt_at: Date | null; sent_at: Date | null; attempts: number; error: string | null }>(
      'SELECT notification_id, next_attempt_at, sent_at, attempts, error FROM push_outbox WHERE user_id = $1 ORDER BY created_at',
      [userId]
    )
  ).rows;

describe.skipIf(!DB_URL)('Web Push queue on PostgreSQL', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL;
    db = await import('@/lib/db');
    notifications = await import('@/lib/notifications');
    delivery = await import('@/lib/push-delivery');
    subscriptions = await import('@/lib/push-subscriptions');
    for (const id of USERS) {
      await db.query(`INSERT INTO profiles (user_id, email, name) VALUES ($1, $2, $3)`, [id, `push-${id}@example.invalid`, `U${id.slice(0, 4)}`]);
    }
    await db.query(`UPDATE profiles SET name = 'Ana', locale = 'es' WHERE user_id = $1`, [ACTOR]);
    await db.query(`UPDATE profiles SET locale = 'en' WHERE user_id = $1`, [WANTS]);
    await db.query(
      `UPDATE profiles SET notification_preferences = '{"friend_request":{"push":false}}'::jsonb WHERE user_id = $1`,
      [OFF]
    );
    for (const id of [WANTS, OFF]) {
      await subscriptions.savePushSubscription(id, { endpoint: endpointOf(id), p256dh: key, auth, userAgent: 'test' });
    }
  });

  afterAll(async () => {
    if (!db) return;
    await db.query('DELETE FROM push_subscriptions WHERE endpoint LIKE $1', ['https://fcm.googleapis.com/fcm/send/test-%']);
    await db.query('DELETE FROM profiles WHERE user_id = ANY($1::uuid[])', [USERS]);
    await db.closeDbPool();
  });

  it('notify() queues only recipients with push on and a device, in the same statement', async () => {
    const delivered = await notifications.notify({
      type: 'friend_request',
      userIds: [WANTS, OFF, NO_DEVICE],
      actorId: ACTOR,
      relatedType: 'friend_request',
      relatedId: randomUUID(),
      actionUrl: '/private/contacts?tab=requests',
    });
    expect(delivered).toHaveLength(3);
    expect(Object.fromEntries(delivered.map((d) => [d.userId, d.pushQueued]))).toEqual({
      [WANTS]: true,
      [OFF]: false,
      [NO_DEVICE]: false,
    });
    expect(await outboxOf(WANTS)).toHaveLength(1);
    expect(await outboxOf(OFF)).toHaveLength(0);
    expect(await outboxOf(NO_DEVICE)).toHaveLength(0);
  });

  it('the worker sends it rendered in the recipient locale, then a 410 removes the device', async () => {
    const sent: { endpoint: string; payload: PushPayload }[] = [];
    // Claims every due row of the database (a dev DB: other pending pushes would be marked sent by the fake sender).
    const summary = await delivery.sendPushBatch(new Date(Date.now() + 1000), {
      vapid: { subject: 'mailto:t@example.com', publicKey: 'p', privateKey: 'k' },
      sender: async (sub, body) => {
        if (sub.endpoint.startsWith('https://fcm.googleapis.com/fcm/send/test-')) {
          sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
        }
        return { statusCode: 201 };
      },
    });
    expect(summary.claimed).toBeGreaterThanOrEqual(1);
    const mine = sent.filter((s) => s.endpoint === endpointOf(WANTS));
    expect(mine).toHaveLength(1);
    expect(mine[0].payload).toMatchObject({
      type: 'friend_request',
      title: 'Rutamigo',
      body: 'Ana sent you a friend request',
      url: '/en/private/contacts?tab=requests',
      badgeCount: 1,
    });
    const [row] = await outboxOf(WANTS);
    expect(row.next_attempt_at).toBeNull();
    expect(row.sent_at).not.toBeNull();
    expect(row.attempts).toBe(1);

    // A new notification, and the push service says the subscription is gone.
    await notifications.notify({ type: 'friend_accepted', userId: WANTS, actorId: ACTOR, relatedType: 'friend_request', relatedId: randomUUID() });
    await delivery.sendPushBatch(new Date(Date.now() + 1000), {
      vapid: { subject: 'mailto:t@example.com', publicKey: 'p', privateKey: 'k' },
      sender: async (sub) => {
        if (sub.endpoint === endpointOf(WANTS)) throw Object.assign(new Error('gone'), { statusCode: 410 });
        return { statusCode: 201 };
      },
    });
    const left = await db.query('SELECT 1 FROM push_subscriptions WHERE endpoint = $1', [endpointOf(WANTS)]);
    expect(left.rowCount).toBe(0);
  });

  it('a chat burst pushes once: a collapse within the quiet window is not queued again', async () => {
    await subscriptions.savePushSubscription(WANTS, { endpoint: endpointOf(WANTS), p256dh: key, auth, userAgent: 'test' });
    const conversation = randomUUID();
    const message = () =>
      notifications.notify({ type: 'message', userId: WANTS, actorId: ACTOR, relatedType: 'conversation', relatedId: conversation, data: { conversationId: conversation } });
    const [first] = await message();
    const [second] = await message();
    expect(first.pushQueued).toBe(true);
    expect(second).toMatchObject({ id: first.id, collapsed: true, pushQueued: false });

    // Older than the quiet window: queued again, refreshing the still-pending row (one per notification).
    await db.query(`UPDATE notifications SET created_at = NOW() - interval '5 minutes' WHERE id = $1`, [first.id]);
    const [third] = await message();
    expect(third).toMatchObject({ id: first.id, collapsed: true, pushQueued: true });
    const pending = await db.query(
      'SELECT COUNT(*)::int AS n FROM push_outbox WHERE notification_id = $1 AND next_attempt_at IS NOT NULL',
      [first.id]
    );
    expect(pending.rows[0].n).toBe(1);
  });

  it('subscribing an endpoint from another account moves it there', async () => {
    const saved = await subscriptions.savePushSubscription(NO_DEVICE, {
      endpoint: endpointOf(OFF),
      p256dh: key,
      auth,
      userAgent: 'other browser',
    });
    expect(saved.created).toBe(false);
    const owner = await db.query<{ user_id: string }>('SELECT user_id FROM push_subscriptions WHERE endpoint = $1', [endpointOf(OFF)]);
    expect(owner.rows[0].user_id).toBe(NO_DEVICE);
    expect((await subscriptions.listPushDevices(OFF, null)).count).toBe(0);
    expect((await subscriptions.listPushDevices(NO_DEVICE, endpointOf(OFF))).devices[0].current).toBe(true);
  });

  it('pruning keeps recent rows', async () => {
    const before = await outboxOf(WANTS);
    await delivery.prunePushOutbox(new Date());
    expect(await outboxOf(WANTS)).toHaveLength(before.length);
  });
});

vi.setConfig({ testTimeout: 20_000 });
