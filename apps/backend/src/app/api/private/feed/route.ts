import { FEED_DEFAULT_LIMIT, FEED_MAX_LIMIT, isFeedTab } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { decodeFeedCursor, getFeed } from '@/lib/feed';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/feed?tab=following|nearby|mine&cursor=&limit=20 — social feed (FeedPage =
 * `{ items: FeedItem[], nextCursor }`), newest first, keyset-paginated with an opaque cursor.
 * `tab` defaults to `following`; `limit` 1–50 (default 20). See docs/features/FEATURE_FEED.md.
 * 400 { field: tab | limit | cursor }.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;

    const rawTab = searchParams.get('tab');
    const tab = rawTab === null || rawTab === '' ? 'following' : rawTab;
    if (!isFeedTab(tab)) return fail('Invalid tab', 400, { field: 'tab' });

    const rawLimit = searchParams.get('limit');
    let limit = FEED_DEFAULT_LIMIT;
    if (rawLimit !== null && rawLimit !== '') {
      if (!/^\d{1,3}$/.test(rawLimit)) return fail('Invalid limit', 400, { field: 'limit' });
      limit = Number(rawLimit);
      if (limit < 1 || limit > FEED_MAX_LIMIT) return fail('Invalid limit', 400, { field: 'limit' });
    }

    const rawCursor = searchParams.get('cursor');
    let cursor = null;
    if (rawCursor !== null && rawCursor !== '') {
      cursor = decodeFeedCursor(rawCursor);
      if (!cursor) return invalidCursor();
    }

    return ok(await getFeed(request.userId!, { tab, limit, cursor }));
  } catch (error) {
    console.error('[Feed] GET error:', error);
    return fail('Internal server error', 500);
  }
});
