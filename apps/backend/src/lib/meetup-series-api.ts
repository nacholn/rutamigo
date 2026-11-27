import { fail } from './api-response';
import { notifyMeetup, notifyPromoted } from './meetup-notify';
import type { SeriesWriteNotices } from './meetup-series';

/** Responses shared by the meetup-series routes. */

export const invalidSeriesId = () => fail('Invalid series id', 400, { field: 'id' });

/**
 * After the commit: the usual per-occurrence notifications (`meetup_updated` with
 * `data.changes`, `meetup_cancelled` with `data.reason` / `reasonCode`, waitlist promotions).
 * There is no "series created" notification on purpose (it would be spam).
 */
export async function notifySeriesWrite(actorId: string, notices: SeriesWriteNotices): Promise<void> {
  for (const n of notices.updated) {
    await notifyMeetup(n.userIds, 'meetup_updated', n.meetup, { actorId, data: n.data });
  }
  for (const n of notices.cancelled) {
    await notifyMeetup(n.userIds, 'meetup_cancelled', n.meetup, { actorId, data: n.data });
  }
  for (const p of notices.promoted) await notifyPromoted(p.userIds, p.meetup);
}
