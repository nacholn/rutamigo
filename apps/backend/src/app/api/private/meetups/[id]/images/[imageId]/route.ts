import type { MeetupImageDeleted } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { failureResponse } from '@/lib/meetup-errors';
import { deleteMeetupImage } from '@/lib/meetup-images';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/private/meetups/:id/images/:imageId — uploader, organiser or group owner / admins.
 * The row goes first (the cover moves to the next photo), then the files.
 * 200 MeetupImageDeleted · 400 · 403 not_allowed · 404 image_not_found | meetup_not_found.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const imageId = readUuid(params.imageId);
    if (!imageId) return fail('Invalid image id', 400, { field: 'imageId' });
    const result = await deleteMeetupImage(request.userId!, id, imageId);
    if (!result.ok) return failureResponse(result);
    await deleteLocalImagesQuietly([result.pathBase]);
    const data: MeetupImageDeleted = { id: result.id, deleted: true, mainImagePathBase: result.mainImagePathBase };
    return ok(data);
  } catch (error) {
    console.error('[MeetupImages] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
