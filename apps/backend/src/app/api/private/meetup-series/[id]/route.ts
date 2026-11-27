import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse, meetupFailures } from '@/lib/meetup-errors';
import { readUuid } from '@/lib/meetup-api';
import { invalidSeriesId, notifySeriesWrite } from '@/lib/meetup-series-api';
import { getSeriesDetail, updateSeries } from '@/lib/meetup-series';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/** GET /api/private/meetup-series/:id — MeetupSeriesDetail · 400 { field: 'id' } · 404 series_not_found. */
export const GET = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidSeriesId();
    const detail = await getSeriesDetail(request.userId!, id);
    return detail ? ok(detail) : failureResponse(meetupFailures.missing('series_not_found'));
  } catch (error) {
    console.error('[MeetupSeries] GET detail error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/meetup-series/:id { scope: 'future', template?, recurrence? } — managers.
 * 200 MeetupSeriesUpdateResult { series, applied } · 400 { field, code } · 403
 * group_manager_required · 404. Occupied occurrences notify `meetup_updated` / `meetup_cancelled`.
 */
export const PATCH = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidSeriesId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const viewer = request.userId!;
    const result = await updateSeries(viewer, id, body);
    if (!result.ok) return failureResponse(result);
    await notifySeriesWrite(viewer, result.notices);
    return ok({ series: await getSeriesDetail(viewer, id), applied: result.applied });
  } catch (error) {
    console.error('[MeetupSeries] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
