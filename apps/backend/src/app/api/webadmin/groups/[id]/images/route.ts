import { IMAGE_LIMITS, type GroupImageList } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { groupExists } from '@/lib/admin-groups';
import { addGroupImages, countGroupImages, listGroupImages } from '@/lib/entity-images';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { receiveImages } from '@/lib/image-api';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

const galleryFull = (remaining: number) =>
  fail('The gallery is full', 409, {
    reason: 'image_limit',
    field: 'photos',
    max: IMAGE_LIMITS.groupGalleryMax,
    remaining,
  });

/** GET /api/webadmin/groups/:id/images — GroupImageList (display order). 404 group_not_found. */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    if (!(await groupExists(id))) return groupNotFound();
    const data: GroupImageList = { items: await listGroupImages(id), max: IMAGE_LIMITS.groupGalleryMax };
    return ok(data);
  } catch (error) {
    console.error('[WebAdmin] Group images GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/webadmin/groups/:id/images — multipart `photos` (1..5 per request, 10 MB each),
 * appended at the end, IMAGE_LIMITS.groupGalleryMax in total. 201 GroupImageList ·
 * 400 { field: 'photos', code } · 404 · 409 image_limit { max, remaining } · 413.
 */
export const POST = withAdmin(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const received = await receiveImages(request, 'photos', 'groups', id, async (count) => {
      if (!(await groupExists(id))) return groupNotFound();
      const remaining = IMAGE_LIMITS.groupGalleryMax - (await countGroupImages(id));
      return count > remaining ? galleryFull(Math.max(0, remaining)) : null;
    });
    if (!received.ok) return received.response;

    let outcome: Awaited<ReturnType<typeof addGroupImages>>;
    try {
      outcome = await addGroupImages(id, received.pathBases, request.userId!);
    } catch (error) {
      await deleteLocalImagesQuietly(received.pathBases);
      throw error;
    }
    if (outcome.kind !== 'added') {
      await deleteLocalImagesQuietly(received.pathBases);
      return outcome.kind === 'full' ? galleryFull(outcome.remaining) : groupNotFound();
    }
    const data: GroupImageList = { items: await listGroupImages(id), max: IMAGE_LIMITS.groupGalleryMax };
    return ok(data, 201, 'Photos added');
  } catch (error) {
    console.error('[WebAdmin] Group images POST error:', error);
    return fail('Internal server error', 500);
  }
});
