import { parseRoutePayload } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { getGroupAccess } from '@/lib/groups';
import { FileValidationError } from '@/lib/local-files';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import {
  gpxErrorResponse,
  invalidRouteField,
  parseRouteFilters,
  readRouteRequest,
  routeFailureResponse,
} from '@/lib/route-api';
import { analyseUpload, createRoute } from '@/lib/route-write';
import { getRouteDetail, searchRoutes } from '@/lib/routes';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/routes?q=&sport=&municipalityId=&near=&radiusKm=&distanceMin=&distanceMax=
 *   &mine=true&groupId=&cursor=&limit=
 * CursorPage<RouteSummary>, newest first: published routes plus mine (`mine=true` → only mine,
 * also unpublished). `groupId` → the routes that group lists (400 { field: 'groupId' } when the
 * group is not visible).
 */
export const GET = withAuth(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const parsed = await parseRouteFilters(params, { tier: 'private' });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    const page = parseCursorParams(params);
    if (!page) return invalidCursor();
    if (parsed.filters.groupId) {
      const group = await getGroupAccess(request.userId!, parsed.filters.groupId);
      if (!group || !group.visible) return fail('Invalid filter', 400, { field: 'groupId' });
    }
    return ok(await searchRoutes(request.userId!, parsed.filters, page));
  } catch (error) {
    console.error('[Routes] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/routes — multipart (`gpx` file + fields) or JSON (manual route).
 * Fields: title, description?, sports (1–4, repeated or JSON), difficulty?, terrain?, routeType?,
 * url?, municipalityId (required without GPX; with GPX the nearest town to the start), and for
 * manual routes distanceKm (required), elevationGainM?, elevationLossM?, maxAltitudeM?,
 * startLatitude/Longitude?; estimatedMinutes? `{ [sport]: minutes }`.
 * 201 RouteDetail · 400 { field, code } (gpx: invalid_file | gpx_no_points |
 * gpx_too_many_points | required | too_many) · 403 no_profile · 413 too_large.
 */
export const POST = withAuth(async (request) => {
  try {
    const read = await readRouteRequest(request);
    if (!read.ok) return read.response;
    const parsed = parseRoutePayload(read.body, { mode: 'create', hasGpx: read.gpx !== null });
    if (!parsed.ok) return invalidRouteField(parsed);

    let analysis: ReturnType<typeof analyseUpload>;
    try {
      analysis = analyseUpload(read.gpx);
    } catch (error) {
      if (error instanceof FileValidationError) return gpxErrorResponse(error);
      throw error;
    }

    const viewer = request.userId!;
    const result = await createRoute(viewer, parsed.value, read.gpx, analysis);
    if (!result.ok) return routeFailureResponse(result);
    return ok(await getRouteDetail(viewer, result.id, true), 201, 'Route created');
  } catch (error) {
    console.error('[Routes] POST error:', error);
    return fail('Internal server error', 500);
  }
});
