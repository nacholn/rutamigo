import { parseMessageId } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { markConversationRead } from '@/lib/chat';
import { chatFailureResponse, invalidConversationId, invalidMessageId, readConversationId } from '@/lib/chat-api';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/conversations/:id/read { messageId } — moves my read watermark forward
 * (never back). 200 `ChatReadResult { conversationId, lastReadMessageId, unreadCount, chat }` ·
 * 400 { field: messageId, code: invalid | not_found } · 404. Catching up with the last message
 * also marks this conversation's message notifications read.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const json = await readJson(request);
    if (!json) return fail('Invalid JSON body', 400);
    const messageId = parseMessageId(json.messageId);
    if (!messageId) return invalidMessageId();
    const result = await markConversationRead(request.userId!, id, messageId);
    if (!result.ok) return chatFailureResponse(result);
    return ok({
      conversationId: result.conversationId,
      lastReadMessageId: result.lastReadMessageId,
      unreadCount: result.unreadCount,
      chat: result.chat,
    });
  } catch (error) {
    console.error('[Chat] POST read error:', error);
    return fail('Internal server error', 500);
  }
});
