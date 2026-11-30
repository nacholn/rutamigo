import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUSH_DELIVERY, PUSH_MAX_ATTEMPTS, PUSH_RETRY_BACKOFF_SECONDS, type PushPayload } from '@rutamigo/config';
import {
  PUSH_CLAIM_LEASE_SECONDS,
  classifySendError,
  deliverPendingPushes,
  prunePushOutbox,
  pushTopic,
  retryDelaySeconds,
  sendPushBatch,
} from '@/lib/push-delivery';
import { fakeDb, OTHER_USER_ID, USER_ID, type FakeResult } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
vi.mock('web-push', () => ({ default: { sendNotification: vi.fn() } }));
import { query } from '@/lib/db';
import webpush from 'web-push';

const mockedQuery = vi.mocked(query);
const send = vi.mocked(webpush.sendNotification);
const NOW = new Date('2026-12-01T10:00:00.000Z');
const OUTBOX = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOTIFICATION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DEV1 = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const DEV2 = 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2';
const VAPID = { subject: 'mailto:test@example.com', publicKey: 'pub', privateKey: 'priv' };

const device = (id: string, endpoint = `https://fcm.googleapis.com/fcm/send/${id}`) => ({
  id,
  endpoint,
  p256dh: 'p',
  auth: 'a',
});

const claimedRow = (overrides: Record<string, unknown> = {}) => ({
  id: OUTBOX,
  user_id: OTHER_USER_ID,
  notification_id: NOTIFICATION,
  attempts: 1,
  payload: {},
  type: 'message',
  data: { conversationId: 'c1', count: 3 },
  action_url: '/private/chat/c1',
  is_read: false,
  locale: 'en',
  is_active: true,
  push_pref: null,
  actor_name: 'Ana',
  unread: 4,
  devices: [device(DEV1)],
  ...overrides,
});

let claimed: Record<string, unknown>[];
const calls = () => mockedQuery.mock.calls.map(([sql, params]) => [String(sql), params ?? []] as [string, unknown[]]);
const outboxUpdate = () => {
  const call = calls().find(([sql]) => sql.includes('UPDATE push_outbox o') && sql.includes('unnest'));
  if (!call) throw new Error('no outbox update');
  const [ids, next, sent, error, payload] = call[1] as [string[], (string | null)[], (string | null)[], (string | null)[], string[]];
  return ids.map((id, i) => ({ id, next: next[i], sent: sent[i], error: error[i], payload: JSON.parse(payload[i]) }));
};
const httpError = (statusCode: number) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });

beforeEach(() => {
  vi.clearAllMocks();
  claimed = [claimedRow()];
  mockedQuery.mockImplementation(
    fakeDb((sql): FakeResult | undefined => (sql.includes('FOR UPDATE SKIP LOCKED') ? { rows: claimed } : undefined))
  );
  send.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
});

const batch = (opts: Parameters<typeof sendPushBatch>[1] = {}) => sendPushBatch(NOW, { vapid: VAPID, ...opts });

describe('sendPushBatch()', () => {
  it('claims due rows with SKIP LOCKED, a lease and parameters only', async () => {
    await batch({ batchSize: 50 });
    const [sql, params] = calls()[0];
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(sql).toContain('attempts = o.attempts + 1');
    expect(sql).toContain('next_attempt_at <= $1::timestamptz');
    expect(params).toEqual([NOW.toISOString(), 50, PUSH_CLAIM_LEASE_SECONDS]);
  });

  it('sends with web-push: rendered text in the recipient locale, locale URL, badge, TTL/urgency/topic', async () => {
    const summary = await batch();
    expect(summary).toMatchObject({ claimed: 1, sent: 1, retrying: 0, failed: 0, skipped: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    const [subscription, body, options] = send.mock.calls[0];
    expect(subscription).toEqual({ endpoint: device(DEV1).endpoint, keys: { p256dh: 'p', auth: 'a' } });
    const payload = JSON.parse(body as string) as PushPayload;
    expect(payload).toEqual({
      notificationId: NOTIFICATION,
      type: 'message',
      title: 'Rutamigo',
      body: 'Ana sent you 3 messages',
      url: '/en/private/chat/c1',
      badgeCount: 4,
    });
    expect(options).toMatchObject({
      TTL: PUSH_DELIVERY.message.ttlSeconds,
      urgency: 'normal',
      topic: pushTopic(NOTIFICATION),
      vapidDetails: VAPID,
    });
    expect(pushTopic(NOTIFICATION)).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
    expect(outboxUpdate()).toEqual([{ id: OUTBOX, next: null, sent: NOW.toISOString(), error: null, payload }]);
    // Device bookkeeping: success recorded.
    const deviceUpdate = calls().find(([sql]) => sql.includes('UPDATE push_subscriptions s'));
    expect(deviceUpdate?.[1]).toEqual([[DEV1], [true], NOW.toISOString()]);
  });

  it('renders Spanish for a Spanish recipient and uses high urgency for reminders', async () => {
    claimed = [
      claimedRow({
        type: 'meetup_reminder',
        locale: 'es',
        actor_name: null,
        action_url: '/private/meetups/m1',
        data: { title: 'Monte', startsAt: '2026-12-01T11:30:00.000Z', timezone: 'Europe/Madrid', window: '2h' },
      }),
    ];
    await batch();
    const payload = JSON.parse(send.mock.calls[0][1] as string) as PushPayload;
    expect(payload.body).toBe('«Monte» empieza en menos de 2 horas, a las 12:30');
    expect(payload.url).toBe('/es/private/meetups/m1');
    expect(send.mock.calls[0][2]).toMatchObject({ urgency: 'high', TTL: PUSH_DELIVERY.meetup_reminder.ttlSeconds });
  });

  it('sends to every device of the recipient, with bounded concurrency', async () => {
    claimed = [claimedRow({ devices: [device(DEV1), device(DEV2)] })];
    let inFlight = 0;
    let peak = 0;
    send.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight -= 1;
      return { statusCode: 201, body: '', headers: {} };
    });
    await batch({ concurrency: 1 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
  });

  it('deletes a subscription on 404/410 (and keeps the others)', async () => {
    claimed = [claimedRow({ devices: [device(DEV1), device(DEV2)] })];
    send.mockImplementation(async (sub) => {
      if ((sub as { endpoint: string }).endpoint.endsWith(DEV1)) throw httpError(410);
      return { statusCode: 201, body: '', headers: {} };
    });
    const summary = await batch();
    expect(summary).toMatchObject({ sent: 1, devicesRemoved: 1 });
    const del = calls().find(([sql]) => sql.startsWith('DELETE FROM push_subscriptions'));
    expect(del).toEqual(['DELETE FROM push_subscriptions WHERE id = ANY($1::uuid[])', [[DEV1]]]);
    expect(outboxUpdate()[0]).toMatchObject({ next: null, sent: NOW.toISOString(), error: null });
  });

  it('a row whose only device is gone finishes without sent_at', async () => {
    send.mockRejectedValue(httpError(404));
    const summary = await batch();
    expect(summary).toMatchObject({ sent: 0, failed: 1, devicesRemoved: 1 });
    expect(outboxUpdate()[0]).toMatchObject({ next: null, sent: null, error: 'gone' });
  });

  it('retries 5xx / 429 / network errors with backoff, only on the failed devices', async () => {
    claimed = [claimedRow({ attempts: 2, devices: [device(DEV1), device(DEV2)] })];
    send.mockImplementation(async (sub) => {
      if ((sub as { endpoint: string }).endpoint.endsWith(DEV2)) throw httpError(500);
      return { statusCode: 201, body: '', headers: {} };
    });
    const summary = await batch();
    expect(summary).toMatchObject({ retrying: 1, sent: 0 });
    const [update] = outboxUpdate();
    expect(update.next).toBe(new Date(NOW.getTime() + PUSH_RETRY_BACKOFF_SECONDS[1] * 1000).toISOString());
    expect(update.sent).toBe(NOW.toISOString());
    expect(update.error).toBe('retry: 500');
    expect(update.payload.retrySubscriptionIds).toEqual([DEV2]);

    // The retry only goes to DEV2.
    vi.clearAllMocks();
    send.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    claimed = [claimedRow({ attempts: 3, payload: update.payload, devices: [device(DEV1), device(DEV2)] })];
    mockedQuery.mockImplementation(fakeDb((sql) => (sql.includes('FOR UPDATE SKIP LOCKED') ? { rows: claimed } : undefined)));
    await batch();
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0][0] as { endpoint: string }).endpoint.endsWith(DEV2)).toBe(true);
    expect(outboxUpdate()[0]).toMatchObject({ next: null, error: null });
  });

  it.each([
    [httpError(429), 'retry'],
    [httpError(503), 'retry'],
    [new Error('ECONNRESET'), 'retry'],
    [httpError(410), 'gone'],
    [httpError(404), 'gone'],
    [httpError(400), 'failed'],
    [httpError(403), 'failed'],
    [httpError(413), 'failed'],
  ])('classifies %s as %s', (error, outcome) => {
    expect(classifySendError(error).outcome).toBe(outcome);
  });

  it('gives up after PUSH_MAX_ATTEMPTS', async () => {
    claimed = [claimedRow({ attempts: PUSH_MAX_ATTEMPTS })];
    send.mockRejectedValue(httpError(503));
    const summary = await batch();
    expect(summary).toMatchObject({ retrying: 0, failed: 1 });
    expect(outboxUpdate()[0]).toMatchObject({ next: null, sent: null, error: 'gave up: 503' });
    const deviceUpdate = calls().find(([sql]) => sql.includes('UPDATE push_subscriptions s'));
    expect(deviceUpdate?.[1]?.slice(0, 2)).toEqual([[DEV1], [false]]);
  });

  it('a permanent 4xx is not retried and keeps the device (marked unsuccessful)', async () => {
    send.mockRejectedValue(httpError(403));
    await batch();
    expect(outboxUpdate()[0]).toMatchObject({ next: null, error: 'failed: 403' });
    expect(calls().some(([sql]) => sql.startsWith('DELETE FROM push_subscriptions'))).toBe(false);
  });

  it.each([
    [{ is_read: true }, 'skipped: read'],
    [{ is_active: false }, 'skipped: inactive'],
    [{ push_pref: false }, 'skipped: push_off'],
    [{ type: 'meetup_participant_joined', push_pref: null }, 'skipped: push_off'], // default off
    [{ devices: null }, 'skipped: no_devices'],
    [{ type: 'nope' }, 'skipped: unknown_type'],
  ])('skips %j without sending', async (overrides, error) => {
    claimed = [claimedRow(overrides)];
    const summary = await batch();
    expect(send).not.toHaveBeenCalled();
    expect(summary.skipped).toBe(1);
    expect(outboxUpdate()[0]).toMatchObject({ next: null, sent: null, error });
  });

  it('writes a whole batch in a fixed number of statements (no query per push)', async () => {
    claimed = Array.from({ length: 30 }, (_, i) =>
      claimedRow({ id: `o${i}`, notification_id: `n${i}`, user_id: i % 2 ? USER_ID : OTHER_USER_ID, devices: [device(`d${i}`)] })
    );
    await batch();
    expect(send).toHaveBeenCalledTimes(30);
    // claim + device results + outbox results
    expect(mockedQuery).toHaveBeenCalledTimes(3);
  });

  it('does nothing else when no row is due', async () => {
    claimed = [];
    await expect(batch()).resolves.toMatchObject({ claimed: 0 });
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });
});

describe('deliverPendingPushes()', () => {
  it('drains full batches and stops on a short one', async () => {
    let round = 0;
    mockedQuery.mockImplementation(
      fakeDb((sql) => {
        if (!sql.includes('FOR UPDATE SKIP LOCKED')) return undefined;
        round += 1;
        return { rows: round <= 2 ? [claimedRow({ id: `o${round}a` }), claimedRow({ id: `o${round}b` })] : [] };
      })
    );
    const total = await deliverPendingPushes(NOW, { vapid: VAPID, batchSize: 2 });
    expect(total).toMatchObject({ batches: 3, claimed: 4, sent: 4 });
  });

  it('stops when the signal aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(deliverPendingPushes(NOW, { vapid: VAPID, signal: controller.signal })).resolves.toMatchObject({
      batches: 0,
    });
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('retry backoff and pruning', () => {
  it('backs off per attempt and clamps at the last step', () => {
    expect(retryDelaySeconds(1)).toBe(PUSH_RETRY_BACKOFF_SECONDS[0]);
    expect(retryDelaySeconds(4)).toBe(PUSH_RETRY_BACKOFF_SECONDS[3]);
    expect(retryDelaySeconds(99)).toBe(PUSH_RETRY_BACKOFF_SECONDS[PUSH_RETRY_BACKOFF_SECONDS.length - 1]);
  });

  it('prunes finished rows after 7 days and stuck pending ones after 2, in batches', async () => {
    const counts = [3, 1];
    mockedQuery.mockImplementation(fakeDb(() => ({ rowCount: counts.shift() ?? 0 })));
    await expect(prunePushOutbox(NOW, { query }, 3)).resolves.toBe(4);
    const [sql, params] = calls()[0];
    expect(sql).toContain('DELETE FROM push_outbox');
    expect(params).toEqual(['2026-11-24T10:00:00.000Z', '2026-11-29T10:00:00.000Z', 3]);
  });
});
