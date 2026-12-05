import { fail, ok } from '@/lib/api-response';
import { getAdminMeetup } from '@/lib/admin-meetups';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { reactivateMeetup } from '@/lib/meetup-lifecycle';
import { notifyMeetup } from '@/lib/meetup-notify';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webadmin/meetups/:id/reactivate — a cancelled meetup back on while its start is
 * ahead. 200 AdminMeetupDetail · 404 · 409 meetup_in_past | not_cancelled.
 */
export const POST = withAdmin(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const adminId = request.userId!;

    const result = await reactivateMeetup(adminId, id, new Date(), { asAdmin: true });
    if (!result.ok) return failureResponse(result);
    if (result.changed) await notifyMeetup(result.notify, 'meetup_reactivated', result.meetup, { actorId: adminId });
    return ok(await getAdminMeetup(id));
  } catch (error) {
    console.error('[WebAdmin] Meetup reactivate error:', error);
    return fail('Internal server error', 500);
  }
});
