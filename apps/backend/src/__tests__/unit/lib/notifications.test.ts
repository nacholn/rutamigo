import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_COLLAPSE_WINDOW_HOURS,
  NOTIFICATION_DEFAULTS,
  PUSH_COLLAPSE_QUIET_SECONDS,
  type NotificationEvent,
} from '@rutamigo/config';
import { blockedEitherWaySql } from '@/lib/blocks';
import { EVENTS_CHANNEL, notify, pruneOldNotifications } from '@/lib/notifications';
import { notifyMeetup } from '@/lib/meetup-notify';
import { fakeDb, OTHER_USER_ID, THIRD_USER_ID, USER_ID, type FakeResult } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
import { query } from '@/lib/db';

const mockedQuery = vi.mocked(query);
const MEETUP_ID = '66666666-6666-4666-8666-666666666666';
const N1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const N2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let answer: (sql: string, params: unknown[]) => FakeResult | undefined;
const calls = () => mockedQuery.mock.calls.map(([sql, params]) => [String(sql), params ?? []] as [string, unknown[]]);
const inserts = () => calls().filter(([sql]) => sql.includes('INSERT INTO notifications'));
const notifies = () => calls().filter(([sql]) => sql.includes('pg_notify'));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  answer = () => undefined;
  mockedQuery.mockImplementation(fakeDb((sql, params) => answer(sql, params)));
});

const base = {
  type: 'friend_request' as const,
  actorId: USER_ID,
  relatedType: 'friend_request' as const,
  relatedId: N2,
  actionUrl: '/private/contacts?tab=requests',
};

describe('notify()', () => {
  it('stores every recipient with a single bulk statement and all values as parameters', async () => {
    await notify({ ...base, userIds: [OTHER_USER_ID, THIRD_USER_ID, OTHER_USER_ID], data: { a: 1 } });
    expect(inserts()).toHaveLength(1);
    expect(mockedQuery).toHaveBeenCalledTimes(1); // nothing stored (fake returns no rows) → no NOTIFY
    const [sql, params] = inserts()[0];
    expect(params).toEqual([
      [OTHER_USER_ID, THIRD_USER_ID],
      'friend_request',
      USER_ID,
      'friend_request',
      N2,
      '/private/contacts?tab=requests',
      '{"a":1}',
      NOTIFICATION_DEFAULTS.friend_request.inApp,
      0,
      NOTIFICATION_DEFAULTS.friend_request.push,
      PUSH_COLLAPSE_QUIET_SECONDS,
    ]);
    expect(sql).toContain('FROM unnest($1::uuid[])');
    expect(sql).not.toContain(OTHER_USER_ID);
  });

  it('excludes the actor (and skips the query when nobody is left)', async () => {
    await notify({ ...base, userIds: [USER_ID, OTHER_USER_ID] });
    expect(inserts()[0][1][0]).toEqual([OTHER_USER_ID]);
    expect(inserts()[0][0]).toContain('r.user_id IS DISTINCT FROM $3::uuid');

    mockedQuery.mockClear();
    await notify({ ...base, userId: USER_ID });
    await notify({ ...base, userIds: [] });
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('filters out recipients who turned in-app off for the type (stored preference, else the default)', async () => {
    await notify({ ...base, userId: OTHER_USER_ID });
    const [sql, params] = inserts()[0];
    expect(sql).toContain("rp.notification_preferences -> $2::text -> 'inApp'");
    expect(sql).toContain('ELSE $8::boolean END');
    expect(sql).toContain('rp.is_active');
    expect(params[7]).toBe(true);
  });

  it('filters out blocks between actor and recipient in either direction', async () => {
    await notify({ ...base, userId: OTHER_USER_ID });
    expect(inserts()[0][0]).toContain(blockedEitherWaySql('$3', 'r.user_id'));
  });

  it('publishes one ra_events NOTIFY per stored row with the small contract payload', async () => {
    answer = (sql) =>
      sql.includes('INSERT INTO notifications')
        ? { rows: [{ id: N1, user_id: OTHER_USER_ID, collapsed: false, push_queued: true }, { id: N2, user_id: THIRD_USER_ID, collapsed: true, push_queued: false }] }
        : undefined;
    const delivered = await notify({ ...base, userIds: [OTHER_USER_ID, THIRD_USER_ID] });
    expect(delivered).toEqual([
      { id: N1, userId: OTHER_USER_ID, type: 'friend_request', collapsed: false, pushQueued: true },
      { id: N2, userId: THIRD_USER_ID, type: 'friend_request', collapsed: true, pushQueued: false },
    ]);
    expect(notifies()).toHaveLength(1);
    const [sql, [channel, payloads]] = notifies()[0];
    expect(sql).toBe('SELECT pg_notify($1, payload) FROM unnest($2::text[]) AS payload');
    expect(channel).toBe(EVENTS_CHANNEL);
    expect(channel).toBe('ra_events');
    const events = (payloads as string[]).map((p) => JSON.parse(p) as NotificationEvent);
    expect(events).toEqual([
      { kind: 'notification', userId: OTHER_USER_ID, id: N1, type: 'friend_request' },
      { kind: 'notification', userId: THIRD_USER_ID, id: N2, type: 'friend_request' },
    ]);
    for (const p of payloads as string[]) expect(Buffer.byteLength(p)).toBeLessThan(8000);
  });

  it('collapses only collapsible types with a related entity', async () => {
    await notify({
      type: 'meetup_participant_joined',
      userId: OTHER_USER_ID,
      actorId: USER_ID,
      relatedType: 'meetup',
      relatedId: MEETUP_ID,
      data: { status: 'signed_up' },
    });
    const [sql, params] = inserts()[0];
    expect(params[8]).toBe(NOTIFICATION_COLLAPSE_WINDOW_HOURS);
    // Same user/type/related, unread, inside the window: bump created_at, latest actor, count + 1.
    expect(sql).toContain('UPDATE notifications n');
    expect(sql).toContain('NOT n.is_read');
    expect(sql).toContain('n.created_at > NOW() - make_interval(hours => $9::int)');
    expect(sql).toContain("jsonb_build_object('count', COALESCE((n.data ->> 'count')::int, 1) + 1)");
    expect(sql).toContain('actor_id = $3::uuid');
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM collapsed c WHERE c.user_id = r.user_id)');

    mockedQuery.mockClear();
    await notify({ type: 'meetup_participant_joined', userId: OTHER_USER_ID, relatedType: 'meetup', relatedId: null });
    expect(inserts()[0][1][8]).toBe(0);
    mockedQuery.mockClear();
    await notify({ type: 'meetup_comment', userId: OTHER_USER_ID, relatedType: 'meetup', relatedId: MEETUP_ID });
    expect(inserts()[0][1][8]).toBe(0);
  });

  it('is best effort: a DB error is logged, never thrown', async () => {
    answer = () => {
      throw new Error('boom');
    };
    await expect(notify({ ...base, userId: OTHER_USER_ID })).resolves.toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });

  it('runs on the given transaction client when passed one', async () => {
    const client = { query: vi.fn(fakeDb(() => undefined)) };
    await notify({ ...base, userId: OTHER_USER_ID }, client);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('notifyMeetup sends one bulk notify for all recipients', async () => {
    const meetup = { id: MEETUP_ID, slug: 's', title: 'T', startsAt: '2026-12-01T08:00:00.000Z' };
    await notifyMeetup([OTHER_USER_ID, THIRD_USER_ID, USER_ID], 'meetup_cancelled', meetup as never, {
      actorId: USER_ID,
      data: { reason: 'rain' },
    });
    expect(inserts()).toHaveLength(1);
    const params = inserts()[0][1];
    expect(params[0]).toEqual([OTHER_USER_ID, THIRD_USER_ID]);
    expect(JSON.parse(params[6] as string)).toEqual({
      meetupId: MEETUP_ID,
      meetupSlug: 's',
      title: 'T',
      startsAt: '2026-12-01T08:00:00.000Z',
      reason: 'rain',
    });
  });
});

describe('pruneOldNotifications()', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');

  it('deletes read rows older than 90 days and unread older than 180, in batches', async () => {
    const counts = [3, 3, 1];
    answer = (sql) => (sql.startsWith('DELETE FROM notifications') ? { rowCount: counts.shift() } : undefined);
    await expect(pruneOldNotifications(now, { query: mockedQuery }, 3)).resolves.toBe(7);
    const deletes = calls().filter(([sql]) => sql.startsWith('DELETE FROM notifications'));
    expect(deletes).toHaveLength(3);
    const [sql, params] = deletes[0];
    expect(sql).toContain('(is_read AND created_at < $1::timestamptz) OR (NOT is_read AND created_at < $2::timestamptz)');
    expect(params).toEqual(['2026-08-29T12:00:00.000Z', '2026-05-31T12:00:00.000Z', 3]);
  });

  it('stops after one statement when there is little to delete', async () => {
    answer = (sql) => (sql.startsWith('DELETE FROM notifications') ? { rowCount: 0 } : undefined);
    await expect(pruneOldNotifications(now)).resolves.toBe(0);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });
});

describe('notify() queues Web Push in the same statement (Block 7b)', () => {
  it('queues only stored rows whose recipient wants push for the type and has a device', async () => {
    await notify({ ...base, userId: OTHER_USER_ID });
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = inserts()[0];
    expect(sql).toContain('INSERT INTO push_outbox (user_id, notification_id)');
    expect(sql).toContain("rp.notification_preferences -> $2::text -> 'push'");
    expect(sql).toContain('ELSE $10::boolean END AS wants_push');
    expect(sql).toContain('WHERE r.wants_push');
    expect(sql).toContain('EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = s.user_id)');
    expect(params[9]).toBe(NOTIFICATION_DEFAULTS.friend_request.push);
    expect(params[10]).toBe(PUSH_COLLAPSE_QUIET_SECONDS);
  });

  it('passes the push default of the type (meetup_participant_joined is off by default)', async () => {
    await notify({ type: 'meetup_participant_joined', userId: OTHER_USER_ID, relatedType: 'meetup', relatedId: MEETUP_ID });
    expect(inserts()[0][1][9]).toBe(false);
  });

  it('does not push again a collapse into a row updated less than the quiet window ago', async () => {
    await notify({ type: 'message', userId: OTHER_USER_ID, actorId: USER_ID, relatedType: 'conversation', relatedId: MEETUP_ID });
    const sql = inserts()[0][0];
    expect(sql).toContain('RETURNING n.id, n.user_id, c.previous_at');
    expect(sql).toContain('s.previous_at IS NULL OR s.previous_at < NOW() - make_interval(secs => $11::int)');
  });

  it('keeps at most one pending outbox row per notification', async () => {
    await notify({ ...base, userId: OTHER_USER_ID });
    expect(inserts()[0][0]).toContain('ON CONFLICT (notification_id) WHERE next_attempt_at IS NOT NULL');
  });

  it('never sends inline: no web-push call, only the bulk statement and the NOTIFY', async () => {
    answer = (sql) =>
      sql.includes('INSERT INTO notifications') ? { rows: [{ id: N1, user_id: OTHER_USER_ID, collapsed: false, push_queued: true }] } : undefined;
    const delivered = await notify({ ...base, userId: OTHER_USER_ID });
    expect(delivered[0].pushQueued).toBe(true);
    expect(mockedQuery).toHaveBeenCalledTimes(2);
    expect(calls().map(([sql]) => sql.includes('pg_notify') || sql.includes('INSERT INTO notifications'))).toEqual([true, true]);
  });
});
