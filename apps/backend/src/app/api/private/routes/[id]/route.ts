import { parseRoutePayload, type RouteDeleted } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { query } from '@/lib/db';
import { FileValidationError } from '@/lib/local-files';
import { withAuth } from '@/lib/middleware/withAuth';
import {
  gpxErrorResponse,
  invalidRouteField,
  invalidRouteId,
  readIdOrSlug,
  readRouteId,
  readRouteRequest,
  routeFailureResponse,
  routeNotFound,
} from '@/lib/route-api';
import { analyseUpload, checkRouteEditable, deleteRoute, isRouteFailure, routeHasGpx, updateRoute } from '@/lib/route-write';
import { getRouteDetail } from '@/lib/routes';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/routes/:idOrSlug — RouteDetail (polyline, stats per sport, photos, GPX
 * download URL, groups, permissions). 404 when deleted or not visible (unpublished and not mine).
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const target = readIdOrSlug(params.id);
    if (!target) return invalidRouteId();
    const detail = await getRouteDetail(request.userId!, target.value, target.byId);
    return detail ? ok(detail) : routeNotFound();
  } catch (error) {
    console.error('[Routes] detail GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/routes/:id — owner or active owner / admins of a group that lists it. Same
 * fields as POST (any subset; `sports` replaces the list), as JSON or multipart with a new `gpx`
 * (replaces stats, polyline and map preview; the old files go after the commit). Typing stats of
 * a route with GPX → 400 { code: 'not_applicable' }. 200 RouteDetail · 400 · 403
 * not_route_editor · 404 route_not_found · 413.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const viewer = request.userId!;
    const allowed = await checkRouteEditable(viewer, id);
    if (isRouteFailure(allowed)) return routeFailureResponse(allowed);

    const read = await readRouteRequest(request);
    if (!read.ok) return read.response;
    const hasGpx = read.gpx !== null || (await routeHasGpx({ query }, id));
    const parsed = parseRoutePayload(read.body, { mode: 'update', hasGpx });
    if (!parsed.ok) return invalidRouteField(parsed);

    let analysis: ReturnType<typeof analyseUpload>;
    try {
      analysis = analyseUpload(read.gpx);
    } catch (error) {
      if (error instanceof FileValidationError) return gpxErrorResponse(error);
      throw error;
    }

    const result = await updateRoute(viewer, id, parsed.value, read.gpx, analysis);
    if (!result.ok) return routeFailureResponse(result);
    return ok(await getRouteDetail(viewer, id, true));
  } catch (error) {
    console.error('[Routes] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/routes/:id — owner only. Used by meetups or series → soft delete
 * (`deleted_at`, removed from every group); otherwise the row and its files are deleted.
 * 200 RouteDeleted { id, mode: 'soft' | 'hard' } · 403 not_route_owner · 404.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const result = await deleteRoute(request.userId!, id);
    if (!result.ok) return routeFailureResponse(result);
    const data: RouteDeleted = { id: result.id, mode: result.mode };
    return ok(data);
  } catch (error) {
    console.error('[Routes] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
