import { isAttendanceStatus } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { setAttendance, type AttendanceTarget } from '@/lib/meetup-lifecycle';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/private/meetups/:id/attendance { userId | guestId, status } — roll call for one
 * person (organiser / group admins). 200 { userId, guestId, attendanceStatus } · 400 { field } ·
 * 403 not_meetup_manager | attendance_disabled · 404 participant_not_found | guest_not_found ·
 * 409 attendance_window_closed | meetup_cancelled | participant_waitlisted.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    if (!isAttendanceStatus(body.status)) return fail('Invalid status', 400, { field: 'status' });
    const userId = body.userId === undefined ? null : readUuid(body.userId);
    const guestId = body.guestId === undefined ? null : readUuid(body.guestId);
    if (body.userId !== undefined && !userId) return fail('Invalid user id', 400, { field: 'userId' });
    if (body.guestId !== undefined && !guestId) return fail('Invalid guest id', 400, { field: 'guestId' });
    if ((userId === null) === (guestId === null)) {
      return fail('Send either userId or guestId', 400, { field: 'userId', code: 'required' });
    }
    const target: AttendanceTarget = userId ? { userId } : { guestId: guestId as string };

    const result = await setAttendance(request.userId!, id, target, body.status);
    if (!result.ok) return failureResponse(result);
    const { ok: _ok, ...data } = result;
    return ok(data);
  } catch (error) {
    console.error('[MeetupAttendance] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
