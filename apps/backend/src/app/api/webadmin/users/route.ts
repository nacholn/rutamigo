import { ADMIN_USER_STATUSES, type AdminUserStatus } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { listAdminUsers } from '@/lib/admin-users';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

const isStatus = (value: string): value is AdminUserStatus =>
  (ADMIN_USER_STATUSES as readonly string[]).includes(value);

/**
 * GET /api/webadmin/users?search=&status=all|active|blocked&limit=&offset=
 * Paginated users (newest first) with town, sports and account status.
 */
export const GET = withAdmin(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const search = (params.get('search') ?? '').trim().slice(0, 100);
    const status = params.get('status') ?? 'all';
    if (!isStatus(status)) return fail('Invalid status', 400, { field: 'status' });

    const { limit, offset } = parsePagination(params, { defaultLimit: 25, maxLimit: 100 });
    return ok(await listAdminUsers({ search, status, limit, offset }));
  } catch (error) {
    console.error('[WebAdmin] Users GET error:', error);
    return fail('Internal server error', 500);
  }
});
