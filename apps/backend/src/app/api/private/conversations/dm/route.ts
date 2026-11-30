import { fail, ok, readJson } from '@/lib/api-response';
import { openDirectConversation } from '@/lib/chat';
import { chatFailureResponse } from '@/lib/chat-api';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidUserId, readUserId } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/conversations/dm { userId } — opens the DM with a friend (creates it the
 * first time). 201 created / 200 existing `ConversationDetail` · 400 { field: 'userId' } /
 * { field: 'userId', code: 'self' } · 403 not_friends | no_profile · 404 user_not_available.
 */
export const POST = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const userId = readUserId(body);
    if (!userId) return invalidUserId();
    const result = await openDirectConversation(request.userId!, userId);
    if (!result.ok) return chatFailureResponse(result);
    return ok(result.conversation, result.created ? 201 : 200);
  } catch (error) {
    console.error('[Chat] POST dm error:', error);
    return fail('Internal server error', 500);
  }
});
