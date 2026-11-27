import { fail, ok, readJson } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { countUnreadNotifications, deleteNotification, setNotificationRead } from '@/lib/notifications';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

const invalidId = () => fail('Invalid notification id', 400, { field: 'id' });
const notFound = () => fail('Notification not found', 404, { reason: 'notification_not_found' });

/**
 * PATCH /api/private/notifications/:id { read: boolean } — marks one of mine read or unread
 * (idempotent; marking read again keeps the first readAt). 404 when it is not mine.
 * `{ id, isRead, readAt, unreadCount }`.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    if (!isUuid(params.id)) return invalidId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    if (typeof body.read !== 'boolean') return fail('Invalid read', 400, { field: 'read' });

    const viewer = request.userId!;
    const state = await setNotificationRead(viewer, params.id.toLowerCase(), body.read);
    if (!state) return notFound();
    return ok({ ...state, unreadCount: await countUnreadNotifications(viewer) });
  } catch (error) {
    console.error('[Notifications] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/private/notifications/:id — deletes one of mine. 404 when it is not mine. */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    if (!isUuid(params.id)) return invalidId();
    const viewer = request.userId!;
    const id = params.id.toLowerCase();
    if (!(await deleteNotification(viewer, id))) return notFound();
    return ok({ id, deleted: true as const, unreadCount: await countUnreadNotifications(viewer) });
  } catch (error) {
    console.error('[Notifications] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
