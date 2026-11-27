import { fail, ok } from '@/lib/api-response';
import { deleteGroupImage } from '@/lib/entity-images';
import { invalidGroupId, readId } from '@/lib/group-api';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/webadmin/groups/:id/images/:imageId — removes the row, then its files.
 * 200 `{ id, deleted: true }` · 400 · 404 image_not_found.
 */
export const DELETE = withAdmin(async (_request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const imageId = readId(params.imageId);
    if (!imageId) return fail('Invalid image id', 400, { field: 'imageId' });
    const pathBase = await deleteGroupImage(id, imageId);
    if (!pathBase) return fail('Not found', 404, { reason: 'image_not_found' });
    await deleteLocalImagesQuietly([pathBase]);
    return ok({ id: imageId, deleted: true });
  } catch (error) {
    console.error('[WebAdmin] Group image DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
