import { CONVERSATIONS_DEFAULT_LIMIT, CONVERSATIONS_MAX_LIMIT, isConversationKind } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { listConversations } from '@/lib/chat';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/conversations?kind=dm|group|meetup&cursor=&limit= —
 * `CursorPage<ConversationSummary>`, most recent activity first, in ONE query (last message
 * preview, unread count from the watermark, other user / group / meetup).
 * 400 { field: 'kind' | 'cursor' }.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const rawKind = searchParams.get('kind');
    if (rawKind && !isConversationKind(rawKind)) return fail('Invalid kind', 400, { field: 'kind', code: 'invalid' });
    const page = parseCursorParams(searchParams, {
      defaultLimit: CONVERSATIONS_DEFAULT_LIMIT,
      maxLimit: CONVERSATIONS_MAX_LIMIT,
    });
    if (!page) return invalidCursor();
    const result = await listConversations(request.userId!, {
      ...page,
      kind: rawKind && isConversationKind(rawKind) ? rawKind : null,
    });
    return ok(result);
  } catch (error) {
    console.error('[Chat] GET conversations error:', error);
    return fail('Internal server error', 500);
  }
});
