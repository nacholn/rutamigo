import type { RouteImagesAdded } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { receiveImages } from '@/lib/image-api';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidRouteId, readRouteId, routeFailureResponse } from '@/lib/route-api';
import { checkRouteUpload, insertRouteImages, listRouteImages } from '@/lib/route-images';

export const dynamic = 'force-dynamic';

/** GET /api/private/routes/:id/images — RouteImageList { items, max, canUpload, remaining }. 404 when not visible. */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const result = await listRouteImages(request.userId!, id);
    return result.ok ? ok(result.list) : routeFailureResponse(result);
  } catch (error) {
    console.error('[RouteImages] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/routes/:id/images — multipart `photos` (1..5, 10 MB each). Owner and
 * managers of a group that lists the route. 201 RouteImagesAdded · 400 { field: 'photos', code }
 * · 403 not_route_editor · 404 · 409 image_limit { max, remaining } · 413.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const viewer = request.userId!;
    const received = await receiveImages(request, 'photos', 'routes', id, async (count) => {
      const failure = await checkRouteUpload(viewer, id, count);
      return failure ? routeFailureResponse(failure) : null;
    });
    if (!received.ok) return received.response;

    let result: Awaited<ReturnType<typeof insertRouteImages>>;
    try {
      result = await insertRouteImages(viewer, id, received.pathBases);
    } catch (error) {
      await deleteLocalImagesQuietly(received.pathBases);
      throw error;
    }
    if (!result.ok) {
      await deleteLocalImagesQuietly(received.pathBases);
      return routeFailureResponse(result);
    }
    const data: RouteImagesAdded = { items: result.items, mainImagePathBase: result.mainImagePathBase };
    return ok(data, 201, 'Photos added');
  } catch (error) {
    console.error('[RouteImages] POST error:', error);
    return fail('Internal server error', 500);
  }
});
