import { parseMessageBody, parseMessageId } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { chatFailureResponse, invalidConversationId, invalidMessageId, readConversationId } from '@/lib/chat-api';
import { deleteMessage, editMessage } from '@/lib/chat-messages';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/private/conversations/:id/messages/:messageId { body } — my own message within
 * EDIT_WINDOW_MINUTES (15). 200 `ChatMessage` (editedAt set) · 400 body · 403 not_message_author
 * | read-only reason · 404 message_not_found · 409 edit_window_closed | message_deleted.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const messageId = parseMessageId(params.messageId);
    if (!messageId) return invalidMessageId();
    const json = await readJson(request);
    if (!json) return fail('Invalid JSON body', 400);
    const body = parseMessageBody(json.body);
    if (!body.ok) return fail('Invalid chat data', 400, { field: body.field, code: body.code });
    const result = await editMessage(request.userId!, id, messageId, body.value);
    return result.ok ? ok(result.message) : chatFailureResponse(result);
  } catch (error) {
    console.error('[Chat] PATCH message error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/conversations/:id/messages/:messageId — soft delete by the author, or by a
 * moderator of a group / meetup chat. 200 `ChatMessageDeleted` (idempotent) · 403 not_allowed ·
 * 404. The photo files go after the commit.
 */
export const DELETE = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const messageId = parseMessageId(params.messageId);
    if (!messageId) return invalidMessageId();
    const result = await deleteMessage(request.userId!, id, messageId);
    if (!result.ok) return chatFailureResponse(result);
    if (result.imagePathBase) await deleteLocalImagesQuietly([result.imagePathBase]);
    return ok({ id: messageId, conversationId: id, deleted: true });
  } catch (error) {
    console.error('[Chat] DELETE message error:', error);
    return fail('Internal server error', 500);
  }
});
