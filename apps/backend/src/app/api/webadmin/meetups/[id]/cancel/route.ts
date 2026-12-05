import { parseCancellationReason } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { getAdminMeetup } from '@/lib/admin-meetups';
import { failureResponse, fieldFailure } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { cancelMeetup } from '@/lib/meetup-lifecycle';
import { notifyMeetup } from '@/lib/meetup-notify';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webadmin/meetups/:id/cancel { reason } — any scheduled meetup.
 * 200 AdminMeetupDetail · 400 { field: 'reason', code } · 404 · 409 not_cancellable.
 * Everyone in it gets `meetup_cancelled`; cancelling again only edits the reason.
 */
export const POST = withAdmin(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const reason = parseCancellationReason(body.reason);
    if (!reason.ok) return failureResponse(fieldFailure(reason));
    const adminId = request.userId!;

    const result = await cancelMeetup(adminId, id, reason.value, { asAdmin: true });
    if (!result.ok) return failureResponse(result);
    if (result.changed) {
      await notifyMeetup(result.notify, 'meetup_cancelled', result.meetup, {
        actorId: adminId,
        data: { reason: reason.value },
      });
    }
    return ok(await getAdminMeetup(id));
  } catch (error) {
    console.error('[WebAdmin] Meetup cancel error:', error);
    return fail('Internal server error', 500);
  }
});
