import { isGroupManager } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { activeRole, getGroupAccess } from '@/lib/groups';
import { withAuth } from '@/lib/middleware/withAuth';
import { listGroupRoutes } from '@/lib/routes';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/groups/:id/routes — GroupRouteList { items (RouteSummary + addedAt), canManage,
 * max } for whoever can see the group. Managers also see unpublished routes. 404 group_not_found.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const access = await getGroupAccess(request.userId!, id);
    if (!access || !access.visible) return groupNotFound();
    return ok(await listGroupRoutes(id, isGroupManager(activeRole(access))));
  } catch (error) {
    console.error('[GroupRoutes] GET error:', error);
    return fail('Internal server error', 500);
  }
});
