import { fail, ok } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { readUuid } from '@/lib/meetup-api';
import { invalidSeriesId } from '@/lib/meetup-series-api';
import { resumeSeries } from '@/lib/meetup-series';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetup-series/:id/resume — managers. Generates the missing occurrences
 * right away. 200 { seriesId, isActive: true, changed, created } · 403 · 404.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidSeriesId();
    const result = await resumeSeries(request.userId!, id);
    if (!result.ok) return failureResponse(result);
    return ok({ seriesId: id, isActive: result.isActive, changed: result.changed, created: result.created });
  } catch (error) {
    console.error('[MeetupSeriesResume] POST error:', error);
    return fail('Internal server error', 500);
  }
});
