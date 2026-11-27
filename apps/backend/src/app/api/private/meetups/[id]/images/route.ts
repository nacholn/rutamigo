import type { MeetupImagesAdded } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { receiveImages } from '@/lib/image-api';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { failureResponse } from '@/lib/meetup-errors';
import { checkMeetupUpload, insertMeetupImages, listMeetupImages } from '@/lib/meetup-images';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/meetups/:id/images?cursor=&limit= — MeetupImagePage (oldest first,
 * block-filtered uploaders) with `canUpload` and `remaining`. 404 when the meetup is not visible.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const page = parseCursorParams(request.nextUrl.searchParams);
    if (!page) return invalidCursor();
    const result = await listMeetupImages(request.userId!, id, page);
    return result.ok ? ok(result.page) : failureResponse(result);
  } catch (error) {
    console.error('[MeetupImages] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/meetups/:id/images — multipart `photos` (1..5 per request, 10 MB each).
 * Organiser, signed-up participants and group owner / admins. 201 MeetupImagesAdded ·
 * 400 { field: 'photos', code } · 403 not_allowed · 404 · 409 meetup_cancelled |
 * image_limit { scope, max, remaining } · 413.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const viewer = request.userId!;
    const received = await receiveImages(request, 'photos', 'meetups', id, async (count) => {
      const failure = await checkMeetupUpload(viewer, id, count);
      return failure ? failureResponse(failure) : null;
    });
    if (!received.ok) return received.response;

    let result: Awaited<ReturnType<typeof insertMeetupImages>>;
    try {
      result = await insertMeetupImages(viewer, id, received.pathBases);
    } catch (error) {
      await deleteLocalImagesQuietly(received.pathBases);
      throw error;
    }
    if (!result.ok) {
      await deleteLocalImagesQuietly(received.pathBases);
      return failureResponse(result);
    }
    const data: MeetupImagesAdded = { items: result.items, mainImagePathBase: result.mainImagePathBase };
    return ok(data, 201, 'Photos added');
  } catch (error) {
    console.error('[MeetupImages] POST error:', error);
    return fail('Internal server error', 500);
  }
});
