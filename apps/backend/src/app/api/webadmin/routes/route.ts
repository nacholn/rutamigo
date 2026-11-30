import { ADMIN_ROUTE_STATUSES, type AdminRouteStatus } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { listAdminRoutes } from '@/lib/admin-routes';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

const isStatus = (v: string): v is AdminRouteStatus => (ADMIN_ROUTE_STATUSES as readonly string[]).includes(v);

/**
 * GET /api/webadmin/routes?search=&status=all|published|unpublished|deleted&limit=&offset=
 * PaginatedData<AdminRoute>, newest first; search matches title or slug.
 */
export const GET = withAdmin(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const search = (params.get('search') ?? '').trim().slice(0, 100);
    const status = params.get('status') || 'all';
    if (!isStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const { limit, offset } = parsePagination(params, { defaultLimit: 25, maxLimit: 100 });
    return ok(await listAdminRoutes({ search, status, limit, offset }));
  } catch (error) {
    console.error('[WebAdmin] Routes GET error:', error);
    return fail('Internal server error', 500);
  }
});
