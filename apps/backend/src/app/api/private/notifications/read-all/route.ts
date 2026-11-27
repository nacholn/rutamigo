import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { countUnreadNotifications, markAllNotificationsRead } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * POST /api/private/notifications/read-all { before? } — marks my unread notifications read.
 * `before` (ISO timestamp, usually the `createdAt` of the newest item the client loaded) leaves
 * anything newer unread. No body = everything. `{ updated, unreadCount }`.
 */
export const POST = withAuth(async (request) => {
  try {
    const text = await request.text();
    let before: Date | null = null;
    if (text.trim() !== '') {
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return fail('Invalid JSON body', 400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Invalid JSON body', 400);
      const raw = (body as Record<string, unknown>).before;
      if (raw !== undefined && raw !== null) {
        if (typeof raw !== 'string' || !ISO_RE.test(raw) || Number.isNaN(Date.parse(raw))) {
          return fail('Invalid before', 400, { field: 'before' });
        }
        before = new Date(raw);
      }
    }

    const viewer = request.userId!;
    const updated = await markAllNotificationsRead(viewer, before);
    return ok({ updated, unreadCount: await countUnreadNotifications(viewer) });
  } catch (error) {
    console.error('[Notifications] read-all POST error:', error);
    return fail('Internal server error', 500);
  }
});
