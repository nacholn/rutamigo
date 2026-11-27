import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { notifyPromoted } from '@/lib/meetup-notify';
import { removeGuest } from '@/lib/meetup-participation';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/private/meetups/:id/guests/:guestId — whoever brought the guest, the organiser or
 * group admins. 200 { guestId, removed: true, counts } · 403 not_allowed · 404 guest_not_found ·
 * 409 meetup_closed. The freed seat promotes the waitlist.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const guestId = readUuid(params.guestId);
    if (!guestId) return fail('Invalid guest id', 400, { field: 'guestId' });

    const result = await removeGuest(request.userId!, id, guestId);
    if (!result.ok) return failureResponse(result);
    await notifyPromoted(result.promoted, result.meetup);
    return ok({ guestId, removed: true, counts: result.counts });
  } catch (error) {
    console.error('[MeetupGuests] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
