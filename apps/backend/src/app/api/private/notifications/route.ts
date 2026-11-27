import { NOTIFICATIONS_DEFAULT_LIMIT, NOTIFICATIONS_MAX_LIMIT } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { listNotifications } from '@/lib/notifications';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

const BOOLEANS: Record<string, boolean> = { true: true, '1': true, false: false, '0': false };

/**
 * GET /api/private/notifications?cursor=&limit=&unreadOnly= — my notifications, newest first.
 * `limit` 1–50 (default 20). `CursorPage<NotificationItem>`.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const rawUnread = searchParams.get('unreadOnly');
    const unreadOnly = rawUnread === null || rawUnread === '' ? false : BOOLEANS[rawUnread];
    if (unreadOnly === undefined) return fail('Invalid unreadOnly', 400, { field: 'unreadOnly' });
    const page = parseCursorParams(searchParams, {
      defaultLimit: NOTIFICATIONS_DEFAULT_LIMIT,
      maxLimit: NOTIFICATIONS_MAX_LIMIT,
    });
    if (!page) return invalidCursor();

    return ok(await listNotifications(request.userId!, { ...page, unreadOnly }));
  } catch (error) {
    console.error('[Notifications] GET error:', error);
    return fail('Internal server error', 500);
  }
});
