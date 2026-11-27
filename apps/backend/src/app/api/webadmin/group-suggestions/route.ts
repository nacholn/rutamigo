import { isGroupSuggestionStatus } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { listAdminSuggestions } from '@/lib/group-suggestions';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

/**
 * GET /api/webadmin/group-suggestions?status=all|pending|approved|rejected&limit=&offset=
 * PaginatedData<AdminGroupSuggestion>: pending first (oldest first), then reviewed (newest first).
 */
export const GET = withAdmin(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const status = params.get('status') || 'all';
    if (status !== 'all' && !isGroupSuggestionStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const { limit, offset } = parsePagination(params, { defaultLimit: 25, maxLimit: 100 });
    return ok(await listAdminSuggestions({ status: status === 'all' ? null : status, limit, offset }));
  } catch (error) {
    console.error('[WebAdmin] GroupSuggestions GET error:', error);
    return fail('Internal server error', 500);
  }
});
