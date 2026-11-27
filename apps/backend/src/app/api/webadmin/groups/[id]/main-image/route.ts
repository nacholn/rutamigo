import type { MainImageResult } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { swapGroupMainImage } from '@/lib/entity-images';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { clearSingleImage, commitSingleImage, receiveSingleImage } from '@/lib/image-api';
import { groupExists } from '@/lib/admin-groups';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/webadmin/groups/:id/main-image — multipart `image` (also for inactive groups).
 * 200 MainImageResult · 400 { field: 'image', code } · 404 group_not_found · 413.
 */
export const PUT = withAdmin(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const received = await receiveSingleImage(request, 'image', 'groups', id, async () =>
      (await groupExists(id)) ? null : groupNotFound()
    );
    if (!received.ok) return received.response;
    if (!(await commitSingleImage(received.pathBase, (p) => swapGroupMainImage(id, p, { activeOnly: false })))) {
      return groupNotFound();
    }
    const data: MainImageResult = { id, mainImagePathBase: received.pathBase };
    return ok(data, 200, 'Image updated');
  } catch (error) {
    console.error('[WebAdmin] Group main image PUT error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/webadmin/groups/:id/main-image — 200 `{ id, mainImagePathBase: null }` · 404. */
export const DELETE = withAdmin(async (_request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    if (!(await clearSingleImage((p) => swapGroupMainImage(id, p, { activeOnly: false })))) return groupNotFound();
    const data: MainImageResult = { id, mainImagePathBase: null };
    return ok(data, 200, 'Image removed');
  } catch (error) {
    console.error('[WebAdmin] Group main image DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
