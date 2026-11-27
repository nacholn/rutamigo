import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse, meetupFailures } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { updateMeetup } from '@/lib/meetup-lifecycle';
import { notifyMeetup, notifyPromoted } from '@/lib/meetup-notify';
import { getMeetupDetail, isMeetupSlug, meetupIdBySlug } from '@/lib/meetups';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/meetups/:idOrSlug — MeetupDetail (organiser, permissions, group with
 * showJoinConfirmation, first participants block-filtered, guests, my status). 404 meetup_not_found.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const raw = params.id;
    const id = readUuid(raw) ?? (isMeetupSlug(raw) ? await meetupIdBySlug(raw) : null);
    if (!id) return failureResponse(meetupFailures.notFound());
    const detail = await getMeetupDetail(request.userId!, id);
    return detail ? ok(detail) : failureResponse(meetupFailures.notFound());
  } catch (error) {
    console.error('[Meetups] GET detail error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/meetups/:id — any subset of MeetupPayload (organiser or group owner /
 * admins, only while scheduled). 200 MeetupDetail · 400 { field, code } · 403 not_meetup_manager ·
 * 404 · 409 meetup_not_editable. Date, town or meeting point changes notify `meetup_updated`.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const viewer = request.userId!;

    const result = await updateMeetup(viewer, id, body);
    if (!result.ok) return failureResponse(result);
    if (result.changes.length > 0) {
      await notifyMeetup(result.notify, 'meetup_updated', result.meetup, {
        actorId: viewer,
        data: { changes: result.changes },
      });
    }
    await notifyPromoted(result.promoted, result.meetup);
    return ok(await getMeetupDetail(viewer, id));
  } catch (error) {
    console.error('[Meetups] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
