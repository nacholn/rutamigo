import { fail, ok } from '@/lib/api-response';
import { removeFriend } from '@/lib/friends';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidUserId } from '@/lib/social-api';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/** DELETE /api/private/friends/:userId — ends the friendship both ways. Idempotent. */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    if (!isUuid(params.userId)) return invalidUserId();
    const other = params.userId.toLowerCase();
    if (other === request.userId) return fail('Invalid user id', 400, { reason: 'self' });

    const removed = await removeFriend(request.userId!, other);
    return ok({ userId: other, removed });
  } catch (error) {
    console.error('[Friends] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
