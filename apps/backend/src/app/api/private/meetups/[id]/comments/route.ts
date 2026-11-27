import { parseCommentContent } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse, fieldFailure } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { addMeetupComment, listMeetupComments } from '@/lib/meetup-comments';
import { notifyMeetup } from '@/lib/meetup-notify';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/meetups/:id/comments?cursor=&limit= — `CursorPage<MeetupComment>`, oldest
 * first, block-filtered. 404 when the meetup is not visible.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const page = parseCursorParams(request.nextUrl.searchParams);
    if (!page) return invalidCursor();
    const result = await listMeetupComments(request.userId!, id, page);
    return result.ok ? ok(result.page) : failureResponse(result);
  } catch (error) {
    console.error('[MeetupComments] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/meetups/:id/comments { content, replyToId? } — organiser, participants and
 * group members. 201 MeetupComment · 400 { field: 'content' | 'replyToId', code } ·
 * 403 not_participant · 404. Notifies the organiser and the replied-to author (`meetup_comment`).
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const content = parseCommentContent(body.content);
    if (!content.ok) return failureResponse(fieldFailure(content));
    let replyToId: string | null = null;
    if (body.replyToId !== undefined && body.replyToId !== null) {
      replyToId = readUuid(body.replyToId);
      if (!replyToId) return fail('Invalid meetup data', 400, { field: 'replyToId', code: 'invalid' });
    }
    const viewer = request.userId!;

    const result = await addMeetupComment(viewer, id, content.value, replyToId);
    if (!result.ok) return failureResponse(result);
    for (const userId of result.notify) {
      await notifyMeetup([userId], 'meetup_comment', result.meetup, {
        actorId: viewer,
        anchor: '#comments',
        data: { commentId: result.comment.id, reply: userId === result.replyToAuthor },
      });
    }
    return ok(result.comment, 201);
  } catch (error) {
    console.error('[MeetupComments] POST error:', error);
    return fail('Internal server error', 500);
  }
});
