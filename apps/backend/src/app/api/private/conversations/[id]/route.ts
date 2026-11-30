import { fail, ok, readJson } from '@/lib/api-response';
import { chatFailures, getConversationDetail, setConversationMute } from '@/lib/chat';
import { chatFailureResponse, invalidConversationId, readConversationId } from '@/lib/chat-api';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * GET /api/private/conversations/:id — `ConversationDetail` (summary + permissions
 * { canWrite, reason, canModerate } + my membership). 404 conversation_not_found.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const detail = await getConversationDetail(request.userId!, id);
    return detail ? ok(detail) : chatFailureResponse(chatFailures.notFound());
  } catch (error) {
    console.error('[Chat] GET conversation error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/conversations/:id { mutedUntil: ISO instant (future) | null } — mutes
 * notifications (and the unread badge) until then; null unmutes.
 * 200 `ConversationMuteResult` · 400 { field: 'mutedUntil', code: invalid | past } · 404.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = Object.keys(body).find((key) => key !== 'mutedUntil');
    if (unknown) return fail('Unknown field', 400, { field: unknown });
    if (!('mutedUntil' in body)) return fail('Invalid chat data', 400, { field: 'mutedUntil', code: 'required' });
    let mutedUntil: Date | null = null;
    if (body.mutedUntil !== null) {
      const raw = body.mutedUntil;
      const time = typeof raw === 'string' && INSTANT_RE.test(raw) ? Date.parse(raw) : NaN;
      if (Number.isNaN(time)) return fail('Invalid chat data', 400, { field: 'mutedUntil', code: 'invalid' });
      if (time <= Date.now()) return fail('Invalid chat data', 400, { field: 'mutedUntil', code: 'past' });
      mutedUntil = new Date(time);
    }
    const result = await setConversationMute(request.userId!, id, mutedUntil);
    if (!result.ok) return chatFailureResponse(result);
    return ok({ conversationId: result.conversationId, mutedUntil: result.mutedUntil, isMuted: result.isMuted });
  } catch (error) {
    console.error('[Chat] PATCH conversation error:', error);
    return fail('Internal server error', 500);
  }
});
