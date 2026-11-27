import { fail, ok } from '@/lib/api-response';
import { listMyInvitations } from '@/lib/group-invitations';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/group-invitations?cursor=&limit= — pending invitations I received, newest
 * first. Inactive groups and inviters blocked either way are hidden.
 */
export const GET = withAuth(async (request) => {
  try {
    const page = parseCursorParams(request.nextUrl.searchParams);
    if (!page) return invalidCursor();
    return ok(await listMyInvitations(request.userId!, page));
  } catch (error) {
    console.error('[GroupInvitations] GET error:', error);
    return fail('Internal server error', 500);
  }
});
