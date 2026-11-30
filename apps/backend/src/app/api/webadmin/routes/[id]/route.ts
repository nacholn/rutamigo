import { parseRoutePayload } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { deleteAdminRoute, getAdminRoute } from '@/lib/admin-routes';
import { query } from '@/lib/db';
import { withAdmin } from '@/lib/middleware/withAdmin';
import {
  invalidRouteField,
  invalidRouteId,
  readRouteId,
  readRouteRequest,
  routeFailureResponse,
  routeNotFound,
} from '@/lib/route-api';
import { routeHasGpx, updateRoute } from '@/lib/route-write';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/routes/:id — AdminRouteDetail (also unpublished and deleted routes). */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const route = await getAdminRoute(id);
    return route ? ok(route) : routeNotFound();
  } catch (error) {
    console.error('[WebAdmin] Route GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/routes/:id (JSON) { isPublished?, ...route fields (any subset) } —
 * publish / unpublish and edit. Deleted routes → 404. 200 AdminRouteDetail · 400 { field, code }.
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
      return fail('Send JSON', 400);
    }
    const read = await readRouteRequest(request, { extraJsonKeys: ['isPublished'] });
    if (!read.ok) return read.response;
    const { isPublished, ...fields } = read.body;
    if (isPublished !== undefined && typeof isPublished !== 'boolean') {
      return invalidRouteField({ field: 'isPublished', code: 'invalid' });
    }
    const parsed = parseRoutePayload(fields, { mode: 'update', hasGpx: await routeHasGpx({ query }, id) });
    if (!parsed.ok) return invalidRouteField(parsed);

    const result = await updateRoute(request.userId!, id, parsed.value, null, null, {
      asAdmin: true,
      isPublished: isPublished as boolean | undefined,
    });
    if (!result.ok) return routeFailureResponse(result);
    return ok(await getAdminRoute(id));
  } catch (error) {
    console.error('[WebAdmin] Route PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/webadmin/routes/:id — hard delete (row and files) only when no meetup or series
 * uses the route. 200 `{ id, deleted: true }` · 404 · 409 route_in_use { meetups, series }.
 */
export const DELETE = withAdmin(async (_request, { params }) => {
  try {
    const id = readRouteId(params.id);
    if (!id) return invalidRouteId();
    const result = await deleteAdminRoute(id);
    if (!result.ok) return routeFailureResponse(result);
    return ok({ id, deleted: true });
  } catch (error) {
    console.error('[WebAdmin] Route DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
