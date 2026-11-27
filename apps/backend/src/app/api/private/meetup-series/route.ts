import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { readUuid } from '@/lib/meetup-api';
import { createSeries, getSeriesDetail, listSeries } from '@/lib/meetup-series';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/meetup-series?groupId=&cursor=&limit= — `CursorPage<MeetupSeriesSummary>`,
 * newest first. Active members only (managers also see paused series). 400 { field: 'groupId' |
 * 'cursor' } · 403 group_membership_required · 404 group_not_found.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const groupId = readUuid(searchParams.get('groupId'));
    if (!groupId) return fail('Invalid group id', 400, { field: 'groupId' });
    const page = parseCursorParams(searchParams);
    if (!page) return invalidCursor();
    const result = await listSeries(request.userId!, groupId, page);
    if (!result.ok) return failureResponse(result);
    return ok(result.page);
  } catch (error) {
    console.error('[MeetupSeries] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/meetup-series { groupId, template, recurrence } — group owner / admins.
 * The first occurrences are created in the same transaction. 201 MeetupSeriesDetail ·
 * 400 { field, code } · 403 no_profile | group_manager_required.
 */
export const POST = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const viewer = request.userId!;
    const result = await createSeries(viewer, body);
    if (!result.ok) return failureResponse(result);
    return ok(await getSeriesDetail(viewer, result.id), 201);
  } catch (error) {
    console.error('[MeetupSeries] POST error:', error);
    return fail('Internal server error', 500);
  }
});
