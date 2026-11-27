import { fail, ok } from '@/lib/api-response';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { getGroupOverview, isGroupSlug } from '@/lib/groups';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/groups/:idOrSlug/overview — group detail, sports, my membership, the first
 * members (block-filtered), counts (pending requests only for owner / admins) and my pending
 * invitation. 404 when it does not exist, is inactive or is private and I am not part of it.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id && !isGroupSlug(params.id)) return invalidGroupId();
    const overview = await getGroupOverview(request.userId!, id ?? params.id, id !== null);
    return overview ? ok(overview) : groupNotFound();
  } catch (error) {
    console.error('[Groups] overview GET error:', error);
    return fail('Internal server error', 500);
  }
});
