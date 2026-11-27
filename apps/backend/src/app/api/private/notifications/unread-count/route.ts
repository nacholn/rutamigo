import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { countUnreadNotifications } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** GET /api/private/notifications/unread-count — `{ count }` of every unread notification (the bell badge). */
export const GET = withAuth(async (request) => {
  try {
    return ok({ count: await countUnreadNotifications(request.userId!) });
  } catch (error) {
    console.error('[Notifications] unread-count GET error:', error);
    return fail('Internal server error', 500);
  }
});
