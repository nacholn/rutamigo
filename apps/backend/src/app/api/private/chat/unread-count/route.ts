import { fail, ok } from '@/lib/api-response';
import { getChatUnreadCount } from '@/lib/chat';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/chat/unread-count — `ChatUnreadCount { conversations, messages }`: visible,
 * non-muted conversations with unread messages and their total (each capped at 100). Same rule
 * as the realtime `badge:update { chat }` (= conversations).
 */
export const GET = withAuth(async (request) => {
  try {
    return ok(await getChatUnreadCount(request.userId!));
  } catch (error) {
    console.error('[Chat] GET unread-count error:', error);
    return fail('Internal server error', 500);
  }
});
