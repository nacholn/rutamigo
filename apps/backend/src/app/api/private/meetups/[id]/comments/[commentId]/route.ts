import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { deleteMeetupComment } from '@/lib/meetup-comments';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/private/meetups/:id/comments/:commentId — author, organiser or group owner /
 * admins. 200 { id, deleted: true } · 403 not_allowed · 404 comment_not_found | meetup_not_found.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const commentId = readUuid(params.commentId);
    if (!commentId) return fail('Invalid comment id', 400, { field: 'commentId' });
    const result = await deleteMeetupComment(request.userId!, id, commentId);
    if (!result.ok) return failureResponse(result);
    return ok({ id: result.id, deleted: result.deleted });
  } catch (error) {
    console.error('[MeetupComments] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
