import { fail, ok, readJson } from '@/lib/api-response';
import { deleteAdminMeetup, getAdminMeetup } from '@/lib/admin-meetups';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { failureResponse, meetupFailures } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { updateMeetup } from '@/lib/meetup-lifecycle';
import { notifyMeetup, notifyPromoted } from '@/lib/meetup-notify';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/meetups/:id — AdminMeetupDetail (any meetup). 404 meetup_not_found. */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const meetup = await getAdminMeetup(id);
    return meetup ? ok(meetup) : failureResponse(meetupFailures.notFound());
  } catch (error) {
    console.error('[WebAdmin] Meetup GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/meetups/:id — any subset of MeetupPayload, same rules as the organiser's
 * edit (only while scheduled, sport and group immutable). 200 AdminMeetupDetail ·
 * 400 { field, code } · 404 · 409 meetup_not_editable. Date, town or meeting point changes
 * notify everyone in it (`meetup_updated`).
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const adminId = request.userId!;

    const result = await updateMeetup(adminId, id, body, new Date(), { asAdmin: true });
    if (!result.ok) return failureResponse(result);
    if (result.changes.length > 0) {
      await notifyMeetup(result.notify, 'meetup_updated', result.meetup, {
        actorId: adminId,
        data: { changes: result.changes },
      });
    }
    await notifyPromoted(result.promoted, result.meetup);
    return ok(await getAdminMeetup(id));
  } catch (error) {
    console.error('[WebAdmin] Meetup PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/webadmin/meetups/:id — hard delete with its sign-ups, comments, photos and chat.
 * People in a scheduled meetup still ahead get `meetup_cancelled`. 200 { id, deleted: true } · 404.
 */
export const DELETE = withAdmin(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const adminId = request.userId!;
    const result = await deleteAdminMeetup(adminId, id);
    if (!result.ok) return failureResponse(result);
    await deleteLocalImagesQuietly(result.imagePathBases);
    if (result.notify.length > 0) {
      await notifyMeetup(result.notify, 'meetup_cancelled', result.meetup, { actorId: adminId });
    }
    return ok({ id, deleted: true });
  } catch (error) {
    console.error('[WebAdmin] Meetup DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
