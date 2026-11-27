import { isParticipantStatus } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { failureResponse, meetupFailures } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { getMeetupAccess, listMeetupParticipants } from '@/lib/meetups';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/meetups/:id/participants?status=signed_up|waitlisted&cursor=&limit= —
 * `CursorPage<MeetupParticipant>`, block-filtered. Signed up by join time (default); waitlisted
 * in queue order with `waitlistPosition`.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get('status') || 'signed_up';
    if (!isParticipantStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const page = parseCursorParams(searchParams);
    if (!page) return invalidCursor();

    const viewer = request.userId!;
    const access = await getMeetupAccess(viewer, id);
    if (!access || !access.visible) return failureResponse(meetupFailures.notFound());
    return ok(await listMeetupParticipants(viewer, id, status, access.createdBy, page));
  } catch (error) {
    console.error('[MeetupParticipants] GET error:', error);
    return fail('Internal server error', 500);
  }
});
