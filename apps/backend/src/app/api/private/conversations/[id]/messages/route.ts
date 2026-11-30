import { parseMessageBody, parseMessageId } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { chatFailureResponse, invalidConversationId, invalidMessageId, parseMessagePageParams, readConversationId } from '@/lib/chat-api';
import { listMessages, notifyNewMessage, postMessage } from '@/lib/chat-messages';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/conversations/:id/messages?before=<id>|after=<id>&limit= (≤ 50, def. 30) —
 * `ChatMessagePage { items (oldest → newest), hasMore }`. Keyset on the message id: `before`
 * scrolls up, `after` catches up after a reconnect. 400 { field: before | after } · 404.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const page = parseMessagePageParams(request.nextUrl.searchParams);
    if (!page.ok) return invalidMessageId(page.field);
    const result = await listMessages(request.userId!, id, page);
    return result.ok ? ok(result.page) : chatFailureResponse(result);
  } catch (error) {
    console.error('[Chat] GET messages error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/conversations/:id/messages { body, replyToId? } — 201 `ChatMessage`.
 * 400 { field: body, code: required | too_long | invalid } / { field: replyToId, code: invalid |
 * not_found } · 403 read-only { reason: not_friends | user_not_available | meetup_cancelled } ·
 * 404 · 429 { reason: rate_limited, retryAfter }. Notifies the other members (one batched,
 * collapsing notify()) after the commit.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const json = await readJson(request);
    if (!json) return fail('Invalid JSON body', 400);
    const body = parseMessageBody(json.body);
    if (!body.ok) return fail('Invalid chat data', 400, { field: body.field, code: body.code });
    let replyToId: string | null = null;
    if (json.replyToId !== undefined && json.replyToId !== null) {
      replyToId = parseMessageId(json.replyToId);
      if (!replyToId) return invalidMessageId('replyToId');
    }
    const result = await postMessage(request.userId!, id, { body: body.value, replyToId });
    if (!result.ok) return chatFailureResponse(result);
    await notifyNewMessage(result.notice);
    return ok(result.message, 201);
  } catch (error) {
    console.error('[Chat] POST message error:', error);
    return fail('Internal server error', 500);
  }
});
