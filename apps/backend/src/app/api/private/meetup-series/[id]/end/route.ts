import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { readUuid } from '@/lib/meetup-api';
import { invalidSeriesId, notifySeriesWrite } from '@/lib/meetup-series-api';
import { endSeries } from '@/lib/meetup-series';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetup-series/:id/end { endsOn: 'YYYY-MM-DD' } — managers. Last day
 * (inclusive, not before today in the series zone). Later occurrences: empty → deleted,
 * occupied → cancelled (`series_ended`, notified). 200 { seriesId, endsOn, deleted, cancelled } ·
 * 400 { field: 'endsOn', code } · 403 · 404.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidSeriesId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const viewer = request.userId!;
    const result = await endSeries(viewer, id, body.endsOn);
    if (!result.ok) return failureResponse(result);
    await notifySeriesWrite(viewer, { updated: [], cancelled: result.notices, promoted: [] });
    return ok({ seriesId: id, endsOn: result.endsOn, deleted: result.deleted, cancelled: result.cancelled });
  } catch (error) {
    console.error('[MeetupSeriesEnd] POST error:', error);
    return fail('Internal server error', 500);
  }
});
