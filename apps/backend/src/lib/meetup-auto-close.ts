import { MEETUP_AUTO_CLOSE_DEFAULT_MINUTES, MEETUP_AUTO_CLOSE_GRACE_MINUTES } from '@rutamigo/config';
import { withTransaction } from './db';

/**
 * Closes the meetups nobody finished (ported from Bicicita's ride-auto-close). The worker
 * (Block 6) calls `closeOverdueMeetups()` periodically; it is idempotent and safe to run from
 * several instances (rows locked with SKIP LOCKED).
 *
 * - Overdue: still `scheduled` or `in_progress` and its start (real or scheduled) + estimated
 *   duration (MEETUP_AUTO_CLOSE_DEFAULT_MINUTES without one) + MEETUP_AUTO_CLOSE_GRACE_MINUTES
 *   is already past. Cancelled and finished meetups are never touched.
 * - status → finished; started_at keeps the real value or becomes the scheduled start;
 *   finished_at = start + duration, never later than now; auto_closed_at marks both as estimates.
 * - Signed-up participants and guests ticked `present` become `completed`. Unmarked ones stay
 *   `signed_up` (nobody took the roll call; a no_show would count against them). Waitlisted
 *   people are left as they are.
 * - Silent: no notifications.
 */

export interface MeetupAutoCloseResult {
  closed: number;
  meetupIds: string[];
}

export async function closeOverdueMeetups(now: Date = new Date()): Promise<MeetupAutoCloseResult> {
  return withTransaction(async (client) => {
    const closed = await client.query<{ id: string }>(
      `/* meetup:auto-close */ WITH overdue AS (
         SELECT m.id,
                COALESCE(m.started_at, m.starts_at) AS start_at,
                COALESCE(m.estimated_minutes, $2::int) AS minutes
           FROM meetups m
          WHERE m.status IN ('scheduled', 'in_progress')
            AND COALESCE(m.started_at, m.starts_at)
                + make_interval(mins => COALESCE(m.estimated_minutes, $2::int) + $3::int) <= $1::timestamptz
          FOR UPDATE OF m SKIP LOCKED
       )
       UPDATE meetups m
          SET status = 'finished',
              started_at = o.start_at,
              finished_at = LEAST(o.start_at + make_interval(mins => o.minutes), $1::timestamptz),
              auto_closed_at = $1::timestamptz
         FROM overdue o
        WHERE m.id = o.id
    RETURNING m.id`,
      [now.toISOString(), MEETUP_AUTO_CLOSE_DEFAULT_MINUTES, MEETUP_AUTO_CLOSE_GRACE_MINUTES]
    );
    const meetupIds = closed.rows.map((r) => r.id);

    if (meetupIds.length > 0) {
      await client.query(
        `/* meetup:auto-close-participants */ UPDATE meetup_participants
            SET attendance_status = 'completed', attendance_updated_at = $2::timestamptz
          WHERE meetup_id = ANY($1::uuid[]) AND status = 'signed_up' AND attendance_status = 'present'`,
        [meetupIds, now.toISOString()]
      );
      await client.query(
        `/* meetup:auto-close-guests */ UPDATE meetup_guests SET attendance_status = 'completed'
          WHERE meetup_id = ANY($1::uuid[]) AND attendance_status = 'present'`,
        [meetupIds]
      );
    }
    return { closed: meetupIds.length, meetupIds };
  });
}
