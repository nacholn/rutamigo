import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { reactivateMeetup } from '@/lib/meetup-lifecycle';
import { notifyMeetup } from '@/lib/meetup-notify';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetups/:id/reactivate — back on while the start is ahead.
 * 200 { meetupId, status: 'scheduled', changed } · 403 · 404 · 409 meetup_in_past | not_cancelled.
 * Everyone else in it gets `meetup_reactivated`.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const viewer = request.userId!;

    const result = await reactivateMeetup(viewer, id);
    if (!result.ok) return failureResponse(result);
    if (result.changed) await notifyMeetup(result.notify, 'meetup_reactivated', result.meetup, { actorId: viewer });
    return ok({ meetupId: id, status: result.status, changed: result.changed });
  } catch (error) {
    console.error('[MeetupReactivate] POST error:', error);
    return fail('Internal server error', 500);
  }
});
