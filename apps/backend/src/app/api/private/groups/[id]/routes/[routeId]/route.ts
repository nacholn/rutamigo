import type { NextResponse } from 'next/server';
import { ROUTE_LIMITS, isGroupManager, type GroupRouteChange } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { withTransaction } from '@/lib/db';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { activeRole, getGroupAccess } from '@/lib/groups';
import { withAuth, type AuthenticatedRequest, type RouteContext } from '@/lib/middleware/withAuth';
import { readRouteId, routeNotFound } from '@/lib/route-api';
import { attachGroupRoute, detachGroupRoute } from '@/lib/routes';

export const dynamic = 'force-dynamic';

const notManager = () => fail('Only the group owner or admins', 403, { reason: 'not_group_manager' });

/** Ids from the path and the manager check: 400 · 404 group_not_found · 403 not_group_manager. */
async function prepare(
  request: AuthenticatedRequest,
  { params }: RouteContext
): Promise<{ ok: false; response: NextResponse } | { ok: true; groupId: string; routeId: string }> {
  const groupId = readId(params.id);
  if (!groupId) return { ok: false, response: invalidGroupId() };
  const routeId = readRouteId(params.routeId);
  if (!routeId) return { ok: false, response: fail('Invalid route id', 400, { field: 'routeId' }) };
  const access = await getGroupAccess(request.userId!, groupId);
  if (!access || !access.visible) return { ok: false, response: groupNotFound() };
  if (!isGroupManager(activeRole(access))) return { ok: false, response: notManager() };
  return { ok: true, groupId, routeId };
}

/**
 * POST /api/private/groups/:id/routes/:routeId — the group's owner / admins list a route they can
 * see. 201 GroupRouteChange (200 when it was already listed) · 403 not_group_manager · 404
 * group_not_found | route_not_found · 409 group_routes_limit { max }.
 */
export const POST = withAuth(async (request, context) => {
  try {
    const ready = await prepare(request, context);
    if (!ready.ok) return ready.response;
    const { groupId, routeId } = ready;
    const outcome = await withTransaction((db) => attachGroupRoute(db, request.userId!, groupId, routeId));
    if (outcome === 'route_not_found') return routeNotFound();
    if (outcome === 'limit') {
      return fail('Too many routes in this group', 409, { reason: 'group_routes_limit', max: ROUTE_LIMITS.groupRoutesMax });
    }
    const data: GroupRouteChange = { groupId, routeId, attached: true };
    return ok(data, outcome === 'added' ? 201 : 200);
  } catch (error) {
    console.error('[GroupRoutes] POST error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/private/groups/:id/routes/:routeId — owner / admins. 200 GroupRouteChange (idempotent). */
export const DELETE = withAuth(async (request, context) => {
  try {
    const ready = await prepare(request, context);
    if (!ready.ok) return ready.response;
    await detachGroupRoute(ready.groupId, ready.routeId);
    const data: GroupRouteChange = { groupId: ready.groupId, routeId: ready.routeId, attached: false };
    return ok(data);
  } catch (error) {
    console.error('[GroupRoutes] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
