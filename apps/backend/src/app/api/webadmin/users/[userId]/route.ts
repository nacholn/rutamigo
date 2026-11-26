import { fail, ok, readJson } from '@/lib/api-response';
import { setUserActive } from '@/lib/admin-users';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/webadmin/users/:userId — { isActive: boolean } blocks or unblocks the account.
 * A blocked user gets 403 (reason: blocked) on every /api/private call from the next request
 * on. Admins cannot block themselves.
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const { userId } = params;
    if (!isUuid(userId)) return fail('Invalid user id', 400, { field: 'userId' });

    const body = await readJson<{ isActive?: unknown }>(request);
    if (!body || typeof body.isActive !== 'boolean') {
      return fail('isActive must be a boolean', 400, { field: 'isActive' });
    }
    if (!body.isActive && userId === request.userId) {
      return fail('You cannot block your own account', 400, { reason: 'self' });
    }

    if (!(await setUserActive(userId, body.isActive))) return fail('User not found', 404);
    return ok({ userId, isActive: body.isActive });
  } catch (error) {
    console.error('[WebAdmin] Users PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
