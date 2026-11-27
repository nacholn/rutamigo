import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { readUuid } from '@/lib/meetup-api';
import { invalidSeriesId } from '@/lib/meetup-series-api';
import { pauseSeries } from '@/lib/meetup-series';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetup-series/:id/pause — managers. Stops generating; existing occurrences
 * stay. 200 { seriesId, isActive: false, changed } · 403 group_manager_required · 404.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidSeriesId();
    const result = await pauseSeries(request.userId!, id);
    if (!result.ok) return failureResponse(result);
    return ok({ seriesId: id, isActive: result.isActive, changed: result.changed });
  } catch (error) {
    console.error('[MeetupSeriesPause] POST error:', error);
    return fail('Internal server error', 500);
  }
});
