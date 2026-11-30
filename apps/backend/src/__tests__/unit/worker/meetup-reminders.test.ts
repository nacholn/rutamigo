import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEETUP_REMINDER_SPECS, sendMeetupReminders } from '@/lib/meetup-reminders';
import { notify } from '@/lib/notifications';
import { OTHER_USER_ID, THIRD_USER_ID, USER_ID, fakeDb } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
vi.mock('@/lib/notifications', () => ({ notify: vi.fn() }));

const NOW = new Date('2026-12-04T08:00:00Z');
const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const M2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const row = (meetupId: string, userId: string, startsAt = '2026-12-05T07:00:00Z') => ({
  meetup_id: meetupId,
  user_id: userId,
  slug: meetupId === M1 ? 'tirada-larga' : 'series',
  title: meetupId === M1 ? 'Tirada larga' : 'Series',
  starts_at: new Date(startsAt),
  timezone: 'Europe/Madrid',
});

const db = { query: vi.fn() };
/** Rows the mark statement returns, per window column, one array per call. */
let marked: Record<string, unknown[][]>;

beforeEach(() => {
  vi.clearAllMocks();
  marked = { reminder_24h_sent_at: [], reminder_2h_sent_at: [] };
  db.query.mockImplementation(
    fakeDb((sql) => {
      const column = sql.includes('SET reminder_24h_sent_at') ? 'reminder_24h_sent_at' : 'reminder_2h_sent_at';
      return { rows: marked[column].shift() ?? [] };
    })
  );
  vi.mocked(notify).mockImplementation(async (input) =>
    [...(input.userIds ?? [])].map((userId, i) => ({ id: `n${i}`, userId, type: input.type, collapsed: false, pushQueued: false }))
  );
});

describe('sendMeetupReminders', () => {
  it('marks first, with windows and the time as parameters, only seats of scheduled meetups', async () => {
    await sendMeetupReminders(NOW, { db });
    expect(db.query).toHaveBeenCalledTimes(2);
    const [sql24, params24] = db.query.mock.calls[0];
    const [sql2, params2] = db.query.mock.calls[1];

    for (const sql of [sql24, sql2]) {
      expect(sql).toContain("WHERE m.status = 'scheduled'"); // cancelled / started / finished skipped
      expect(sql).toContain("AND mp.status = 'signed_up'"); // waitlisted never reminded
      expect(sql).toContain('FOR UPDATE OF mp SKIP LOCKED');
      expect(sql).toContain('RETURNING mp.meetup_id, mp.user_id');
    }
    expect(sql24).toContain('SET reminder_24h_sent_at = $1::timestamptz');
    expect(sql24).toContain('mp.reminder_24h_sent_at IS NULL OR mp.reminder_24h_sent_at < m.starts_at');
    expect(sql2).toContain('SET reminder_2h_sent_at = $1::timestamptz');
    expect(params24).toEqual([NOW.toISOString(), 24 * 60, 6 * 60, 1000]);
    expect(params2).toEqual([NOW.toISOString(), 2 * 60, 0, 1000]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('notifies once per meetup with all its marked participants (batch) and the window data', async () => {
    marked.reminder_24h_sent_at = [[row(M1, USER_ID), row(M1, OTHER_USER_ID), row(M2, THIRD_USER_ID)]];
    marked.reminder_2h_sent_at = [[row(M2, USER_ID, '2026-12-04T09:30:00Z')]];

    const result = await sendMeetupReminders(NOW, { db });
    expect(result).toEqual({
      '24h': { marked: 3, meetups: 2, delivered: 3 },
      '2h': { marked: 1, meetups: 1, delivered: 1 },
    });
    expect(notify).toHaveBeenCalledTimes(3);
    const first = vi.mocked(notify).mock.calls[0][0];
    expect([...(first.userIds ?? [])]).toEqual([USER_ID, OTHER_USER_ID]);
    expect(first).toMatchObject({
      type: 'meetup_reminder',
      relatedType: 'meetup',
      relatedId: M1,
      actionUrl: `/private/meetups/${M1}`,
      data: {
        meetupId: M1,
        meetupSlug: 'tirada-larga',
        title: 'Tirada larga',
        startsAt: '2026-12-05T07:00:00.000Z',
        window: '24h',
        timezone: 'Europe/Madrid',
      },
    });
    expect(first.actorId ?? null).toBeNull();
    expect(vi.mocked(notify).mock.calls[2][0]).toMatchObject({ relatedId: M2, data: { window: '2h' } });
  });

  it('is idempotent: rows already marked are not returned, so a second run notifies nobody', async () => {
    marked.reminder_24h_sent_at = [[row(M1, USER_ID)]];
    await sendMeetupReminders(NOW, { db });
    expect(notify).toHaveBeenCalledTimes(1);
    vi.mocked(notify).mockClear();
    await sendMeetupReminders(NOW, { db });
    expect(notify).not.toHaveBeenCalled();
  });

  it('loops in batches until a short batch', async () => {
    marked.reminder_24h_sent_at = [[row(M1, USER_ID), row(M1, OTHER_USER_ID)], [row(M2, USER_ID)]];
    const result = await sendMeetupReminders(NOW, { db, batchSize: 2 });
    expect(result['24h'].marked).toBe(3);
    // 24h: two batches (2, then 1 < 2); 2h: one empty batch.
    expect(db.query).toHaveBeenCalledTimes(3);
    expect(db.query.mock.calls[0][1][3]).toBe(2);
  });

  it('stops looping when the job is aborted', async () => {
    marked.reminder_24h_sent_at = [[row(M1, USER_ID)], [row(M2, USER_ID)]];
    const controller = new AbortController();
    controller.abort();
    const result = await sendMeetupReminders(NOW, { db, batchSize: 1, signal: controller.signal });
    expect(result['24h'].marked).toBe(1);
  });

  it('only whitelisted columns reach the SQL', () => {
    expect(MEETUP_REMINDER_SPECS.map((s) => s.column)).toEqual(['reminder_24h_sent_at', 'reminder_2h_sent_at']);
    expect(MEETUP_REMINDER_SPECS.map((s) => s.window)).toEqual(['24h', '2h']);
  });
});
