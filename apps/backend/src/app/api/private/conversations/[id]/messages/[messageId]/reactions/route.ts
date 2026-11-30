import { isReactionEmoji, parseMessageId, REACTION_EMOJIS } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { chatFailureResponse, invalidConversationId, invalidMessageId, readConversationId } from '@/lib/chat-api';
import { setReaction } from '@/lib/chat-messages';
import { withAuth, type AuthenticatedRequest, type RouteContext } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * PUT (add) | DELETE (remove) /api/private/conversations/:id/messages/:messageId/reactions
 * { emoji } — one of REACTION_EMOJIS. 200 `ChatReactionResult { messageId, reactions }`
 * (idempotent) · 400 { field: emoji, code: invalid, allowed } · 403 read-only (adding) · 404.
 */
async function handle(request: AuthenticatedRequest, { params }: RouteContext, add: boolean) {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const messageId = parseMessageId(params.messageId);
    if (!messageId) return invalidMessageId();
    const json = await readJson(request);
    if (!json) return fail('Invalid JSON body', 400);
    if (!isReactionEmoji(json.emoji)) {
      return fail('Invalid chat data', 400, { field: 'emoji', code: 'invalid', allowed: REACTION_EMOJIS });
    }
    const result = await setReaction(request.userId!, id, messageId, json.emoji, add);
    return result.ok ? ok({ messageId, reactions: result.reactions }) : chatFailureResponse(result);
  } catch (error) {
    console.error('[Chat] reaction error:', error);
    return fail('Internal server error', 500);
  }
}

export const PUT = withAuth((request, context) => handle(request, context, true));
export const DELETE = withAuth((request, context) => handle(request, context, false));
