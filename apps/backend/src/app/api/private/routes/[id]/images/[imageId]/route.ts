import type { RouteImageDeleted } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidRouteId, readRouteId, routeFailureResponse } from '@/lib/route-api';
import { deleteRouteImage } from '@/lib/route-images';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/private/routes/:id/images/:imageId — uploader, owner or group managers. The row
 * goes first (the main image moves to the next photo or back to the map), then the files.
 * 200 RouteImageDeleted · 400 · 403 not_allowed · 404 image_not_found | route_not_found.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const imageId = readRouteId(params.imageId);
    if (!imageId) return fail('Invalid image id', 400, { field: 'imageId' });
    const result = await deleteRouteImage(request.userId!, id, imageId);
    if (!result.ok) return routeFailureResponse(result);
    await deleteLocalImagesQuietly([result.pathBase]);
    const data: RouteImageDeleted = { id: result.id, deleted: true, mainImagePathBase: result.mainImagePathBase };
    return ok(data);
  } catch (error) {
    console.error('[RouteImages] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
