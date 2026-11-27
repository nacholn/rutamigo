import { isGroupManager, type MainImageResult } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { swapGroupMainImage } from '@/lib/entity-images';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { activeRole, getGroupAccess } from '@/lib/groups';
import { clearSingleImage, commitSingleImage, receiveSingleImage } from '@/lib/image-api';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

const notManager = () => fail('Only the group owner or admins', 403, { reason: 'not_group_manager' });

/** 404 when the group is gone or hidden from the viewer, 403 unless they are an active owner / admin. */
async function managerCheck(viewer: string, groupId: string) {
  const access = await getGroupAccess(viewer, groupId);
  if (!access || !access.visible) return groupNotFound();
  if (!isGroupManager(activeRole(access))) return notManager();
  return null;
}

/**
 * PUT /api/private/groups/:id/main-image — multipart `image` (one image, 10 MB; 4 WebP sizes).
 * Owner / admins only. 200 MainImageResult · 400 { field: 'image', code } · 403
 * not_group_manager · 404 group_not_found · 413.
 */
export const PUT = withAuth(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const viewer = request.userId!;
    const received = await receiveSingleImage(request, 'image', 'groups', id, () => managerCheck(viewer, id));
    if (!received.ok) return received.response;
    if (!(await commitSingleImage(received.pathBase, (p) => swapGroupMainImage(id, p, { activeOnly: true })))) {
      return groupNotFound();
    }
    const data: MainImageResult = { id, mainImagePathBase: received.pathBase };
    return ok(data, 200, 'Image updated');
  } catch (error) {
    console.error('[GroupMainImage] PUT error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/private/groups/:id/main-image — owner / admins. 200 `{ id, mainImagePathBase: null }`. */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const denied = await managerCheck(request.userId!, id);
    if (denied) return denied;
    if (!(await clearSingleImage((p) => swapGroupMainImage(id, p, { activeOnly: true })))) return groupNotFound();
    const data: MainImageResult = { id, mainImagePathBase: null };
    return ok(data, 200, 'Image removed');
  } catch (error) {
    console.error('[GroupMainImage] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
