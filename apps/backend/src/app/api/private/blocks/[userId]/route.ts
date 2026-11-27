import { fail, ok } from '@/lib/api-response';
import { unblockUser } from '@/lib/blocks';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidUserId } from '@/lib/social-api';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/private/blocks/:userId — unblocks (path param, not query). Idempotent. The
 * friendship and requests removed by the block do not come back.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    if (!isUuid(params.userId)) return invalidUserId();
    const other = params.userId.toLowerCase();
    if (other === request.userId) return fail('Invalid user id', 400, { reason: 'self' });

    const wasBlocked = await unblockUser(request.userId!, other);
    return ok({ userId: other, blocked: false, wasBlocked });
  } catch (error) {
    console.error('[Blocks] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
