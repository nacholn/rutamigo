import { parseCancellationReason } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse, fieldFailure } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { cancelMeetup } from '@/lib/meetup-lifecycle';
import { notifyMeetup } from '@/lib/meetup-notify';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetups/:id/cancel { reason } — organiser or group owner / admins.
 * 200 { meetupId, status: 'cancelled', changed } · 400 { field: 'reason', code } ·
 * 403 not_meetup_manager · 404 · 409 not_cancellable. Everyone else in it gets `meetup_cancelled`
 * (data.reason). Cancelling again only edits the reason (nobody notified).
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const reason = parseCancellationReason(body.reason);
    if (!reason.ok) return failureResponse(fieldFailure(reason));
    const viewer = request.userId!;

    const result = await cancelMeetup(viewer, id, reason.value);
    if (!result.ok) return failureResponse(result);
    if (result.changed) {
      await notifyMeetup(result.notify, 'meetup_cancelled', result.meetup, {
        actorId: viewer,
        data: { reason: reason.value },
      });
    }
    return ok({ meetupId: id, status: result.status, changed: result.changed });
  } catch (error) {
    console.error('[MeetupCancel] POST error:', error);
    return fail('Internal server error', 500);
  }
});
