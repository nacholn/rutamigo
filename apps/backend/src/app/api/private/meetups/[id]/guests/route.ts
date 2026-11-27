import { parseGuestName } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse, fieldFailure } from '@/lib/meetup-errors';
import { invalidMeetupId, readUuid } from '@/lib/meetup-api';
import { addGuest } from '@/lib/meetup-participation';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/private/meetups/:id/guests { name } — bring someone without an account (takes a
 * seat). 201 { guest: MeetupGuest, counts } · 400 { field: 'name' } · 403 not_participant · 404 ·
 * 409 meetup_full | guest_limit | meetup_cancelled | meetup_closed.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readUuid(params.id);
    if (!id) return invalidMeetupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const name = parseGuestName(body.name);
    if (!name.ok) return failureResponse(fieldFailure(name));

    const result = await addGuest(request.userId!, id, name.value);
    if (!result.ok) return failureResponse(result);
    return ok({ guest: result.guest, counts: result.counts }, 201);
  } catch (error) {
    console.error('[MeetupGuests] POST error:', error);
    return fail('Internal server error', 500);
  }
});
