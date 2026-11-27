import type { MeetupLeaveResult, MeetupRsvpResult } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { notifyMeetup, notifyPromoted } from '@/lib/meetup-notify';
import { joinMeetup, leaveMeetup } from '@/lib/meetup-participation';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/private/meetups/:id/rsvp — join (idempotent). 200 MeetupRsvpResult: `status` is
 * `signed_up`, or `waitlisted` (with `waitlistPosition`) when the meetup is full; `changed: false`
 * on a repeat. 403 no_profile | group_membership_required · 404 · 409 meetup_cancelled | meetup_closed.
 * The organiser is notified `meetup_participant_joined` (data.status).
 */
export const PUT = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const viewer = request.userId!;

    const result = await joinMeetup(viewer, id);
    if (!result.ok) return failureResponse(result);
    if (result.notifyOrganizer) {
      await notifyMeetup([result.notifyOrganizer], 'meetup_participant_joined', result.meetup, {
        actorId: viewer,
        data: { status: result.status },
      });
    }
    await notifyPromoted(result.promoted, result.meetup);
    const data: MeetupRsvpResult = {
      meetupId: id,
      status: result.status,
      waitlistPosition: result.waitlistPosition,
      changed: result.changed,
      counts: result.counts,
    };
    return ok(data, 200, result.status === 'waitlisted' ? 'The meetup is full: you are on the waitlist' : undefined);
  } catch (error) {
    console.error('[MeetupRsvp] PUT error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/meetups/:id/rsvp — leave (idempotent: `left: false` when not in).
 * 409 organizer_cannot_leave | meetup_closed. Freed seats promote the waitlist
 * (`meetup_waitlist_promoted`).
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();

    const result = await leaveMeetup(request.userId!, id);
    if (!result.ok) return failureResponse(result);
    await notifyPromoted(result.promoted, result.meetup);
    const data: MeetupLeaveResult = { meetupId: id, left: result.left, counts: result.counts };
    return ok(data);
  } catch (error) {
    console.error('[MeetupRsvp] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
