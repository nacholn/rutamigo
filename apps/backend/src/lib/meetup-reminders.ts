import type { MeetupReminderWindow } from '@rutamigo/config';
import { query, type Queryable } from './db';
import { meetupData, meetupUrl } from './meetup-notify';
import { notify } from './notifications';

/**
 * Meetup reminders (Block 6, run by the worker's `meetup-reminders` job every 5 minutes).
 *
 * For each window, the participants with a seat (`status = 'signed_up'`, never the waitlist) of
 * `scheduled` meetups (cancelled, started and finished ones are skipped) that start inside it:
 *
 * - `24h`: starts in (now + 6 h, now + 24 h]. Someone who signs up less than 6 h before only
 *   gets the 2 h one, so the two never arrive minutes apart.
 * - `2h`:  starts in (now, now + 2 h].
 *
 * Idempotent and safe with several workers: one statement marks the rows first
 * (`reminder_<window>_sent_at`, `FOR UPDATE SKIP LOCKED`) and returns them; then one notify()
 * per meetup with all its recipients. At most once: if notify() fails after the mark, that
 * reminder is lost (it is only a reminder). A marker older than `starts_at - lead` belongs to an
 * earlier schedule (the meetup moved later), so it is sent again for the new time.
 */

export interface ReminderWindowSpec {
  window: MeetupReminderWindow;
  /** Reminded once the start is at most this far away. */
  leadMinutes: number;
  /** ...and still more than this far away. */
  minLeadMinutes: number;
  /** Server-side whitelist: the only identifiers interpolated into the SQL below. */
  column: 'reminder_24h_sent_at' | 'reminder_2h_sent_at';
}

export const MEETUP_REMINDER_SPECS: readonly ReminderWindowSpec[] = [
  { window: '24h', leadMinutes: 24 * 60, minLeadMinutes: 6 * 60, column: 'reminder_24h_sent_at' },
  { window: '2h', leadMinutes: 2 * 60, minLeadMinutes: 0, column: 'reminder_2h_sent_at' },
];

export const REMINDER_BATCH_SIZE = 1000;

export interface ReminderWindowResult {
  /** Participant rows marked in this run. */
  marked: number;
  meetups: number;
  /** Notifications stored (preferences, inactive accounts… filter some out). */
  delivered: number;
}

export type MeetupRemindersResult = Record<MeetupReminderWindow, ReminderWindowResult>;

interface MarkedRow {
  meetup_id: string;
  user_id: string;
  slug: string;
  title: string;
  starts_at: Date;
  timezone: string;
}

const markSql = (column: ReminderWindowSpec['column']) => `/* meetup:reminders-mark */ WITH due AS (
  SELECT mp.meetup_id, mp.user_id
    FROM meetups m
    JOIN meetup_participants mp ON mp.meetup_id = m.id
   WHERE m.status = 'scheduled'
     AND m.starts_at > $1::timestamptz + make_interval(mins => $3::int)
     AND m.starts_at <= $1::timestamptz + make_interval(mins => $2::int)
     AND mp.status = 'signed_up'
     AND (mp.${column} IS NULL OR mp.${column} < m.starts_at - make_interval(mins => $2::int))
   ORDER BY m.starts_at, mp.meetup_id, mp.user_id
   LIMIT $4
   FOR UPDATE OF mp SKIP LOCKED
)
UPDATE meetup_participants mp
   SET ${column} = $1::timestamptz
  FROM due
  JOIN meetups m ON m.id = due.meetup_id
 WHERE mp.meetup_id = due.meetup_id AND mp.user_id = due.user_id
RETURNING mp.meetup_id, mp.user_id, m.slug, m.title, m.starts_at, m.timezone`;

async function remindWindow(
  spec: ReminderWindowSpec,
  now: Date,
  db: Queryable,
  batchSize: number,
  signal?: AbortSignal
): Promise<ReminderWindowResult> {
  const result: ReminderWindowResult = { marked: 0, meetups: 0, delivered: 0 };
  for (;;) {
    const marked = await db.query<MarkedRow>(markSql(spec.column), [
      now.toISOString(),
      spec.leadMinutes,
      spec.minLeadMinutes,
      batchSize,
    ]);
    const byMeetup = new Map<string, { row: MarkedRow; userIds: string[] }>();
    for (const row of marked.rows) {
      const entry = byMeetup.get(row.meetup_id) ?? { row, userIds: [] };
      entry.userIds.push(row.user_id);
      byMeetup.set(row.meetup_id, entry);
    }
    for (const { row, userIds } of byMeetup.values()) {
      const ref = { id: row.meetup_id, slug: row.slug, title: row.title, startsAt: row.starts_at.toISOString() };
      const delivered = await notify(
        {
          userIds,
          type: 'meetup_reminder',
          relatedType: 'meetup',
          relatedId: ref.id,
          actionUrl: meetupUrl(ref.id),
          data: { ...meetupData({ ...ref, organizerId: null }), window: spec.window, timezone: row.timezone },
        },
        db
      );
      result.delivered += delivered.length;
    }
    result.marked += marked.rows.length;
    result.meetups += byMeetup.size;
    if (marked.rows.length < batchSize || signal?.aborted) return result;
  }
}

/** Sends the due 24 h and 2 h reminders. See the header for the windows and guarantees. */
export async function sendMeetupReminders(
  now: Date = new Date(),
  { db = { query }, batchSize = REMINDER_BATCH_SIZE, signal }: { db?: Queryable; batchSize?: number; signal?: AbortSignal } = {}
): Promise<MeetupRemindersResult> {
  const result = {} as MeetupRemindersResult;
  for (const spec of MEETUP_REMINDER_SPECS) {
    result[spec.window] = await remindWindow(spec, now, db, batchSize, signal);
  }
  return result;
}
