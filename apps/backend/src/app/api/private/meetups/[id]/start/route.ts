import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { startMeetup } from '@/lib/meetup-lifecycle';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetups/:id/start — "we're off" (organiser / group admins).
 * 200 { meetupId, status: 'in_progress', startedAt, finishedAt, changed } · 403 · 404 ·
 * 409 too_early | meetup_cancelled | meetup_finished.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const result = await startMeetup(request.userId!, id);
    if (!result.ok) return failureResponse(result);
    const { ok: _ok, ...data } = result;
    return ok({ meetupId: id, ...data });
  } catch (error) {
    console.error('[MeetupStart] POST error:', error);
    return fail('Internal server error', 500);
  }
});
