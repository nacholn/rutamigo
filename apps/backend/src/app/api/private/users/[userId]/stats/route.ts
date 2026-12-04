import { isSportSlug, USER_STATS_WEEKS } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidUserId, notAvailable } from '@/lib/social-api';
import { getUserStats, parseStatsWeeks } from '@/lib/user-stats';
import { isUuid } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/users/:userId/stats?sport=<slug>&weeks=12 — activity stats (UserStats):
 * weekly series (Monday, Europe/Madrid; empty weeks as zeros), totals over the window, this
 * week, lifetime counters and sports practised. `userId` may be `me`. `sport` optional (all);
 * `weeks` 4–52, default 12. If the owner's activityVisibility hides it from me:
 * `{ restricted: true, ...nulls }`. 400 { field: userId | sport | weeks } · 404 user_not_available.
 */
export const GET = withAuth(async (request, { params }) => {
  try {
    const viewer = request.userId!;
    const rawId = params.userId;
    if (rawId !== 'me' && !isUuid(rawId)) return invalidUserId();
    const owner = rawId === 'me' ? viewer : rawId.toLowerCase();

    const searchParams = request.nextUrl.searchParams;
    const rawSport = searchParams.get('sport');
    const sport = rawSport === null || rawSport === '' ? null : rawSport;
    if (sport !== null && !isSportSlug(sport)) return fail('Invalid sport', 400, { field: 'sport' });
    const weeks = parseStatsWeeks(searchParams.get('weeks'), USER_STATS_WEEKS);
    if (weeks === null) return fail('Invalid weeks', 400, { field: 'weeks' });

    const stats = await getUserStats(viewer, owner, { sport, weeks });
    return stats ? ok(stats) : notAvailable();
  } catch (error) {
    console.error('[Users] stats GET error:', error);
    return fail('Internal server error', 500);
  }
});
