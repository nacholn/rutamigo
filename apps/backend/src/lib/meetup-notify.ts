import type { NotificationType } from '@rutamigo/config';
import { notify } from './notifications';
import type { MeetupRef } from './meetup-participation';

/**
 * Meetup notifications (best effort, after the transaction commits). related = `meetup` / id,
 * action_url = `/private/meetups/{id}` (`#comments` for comments). `data` always carries
 * `meetupId, meetupSlug, title, startsAt` so the web can render the text without a lookup.
 */

export const meetupUrl = (id: string) => `/private/meetups/${id}`;

export const meetupData = (m: MeetupRef) => ({
  meetupId: m.id,
  meetupSlug: m.slug,
  title: m.title,
  startsAt: m.startsAt,
});

export async function notifyMeetup(
  userIds: Iterable<string>,
  type: NotificationType,
  meetup: MeetupRef,
  { actorId = null, data = {}, anchor = '' }: { actorId?: string | null; data?: Record<string, unknown>; anchor?: string } = {}
): Promise<void> {
  for (const userId of new Set(userIds)) {
    if (userId === actorId) continue;
    await notify({
      userId,
      type,
      actorId,
      relatedType: 'meetup',
      relatedId: meetup.id,
      actionUrl: `${meetupUrl(meetup.id)}${anchor}`,
      data: { ...meetupData(meetup), ...data },
    });
  }
}

/** People who got a seat from the waitlist. */
export const notifyPromoted = (userIds: string[], meetup: MeetupRef) =>
  notifyMeetup(userIds, 'meetup_waitlist_promoted', meetup);
