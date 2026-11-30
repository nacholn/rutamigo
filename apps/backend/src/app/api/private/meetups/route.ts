import { fail, ok, readJson } from '@/lib/api-response';
import { failureResponse } from '@/lib/meetup-errors';
import { parseMeetupFilters } from '@/lib/meetup-api';
import { createMeetup } from '@/lib/meetup-lifecycle';
import { getMeetupDetail, searchMeetups } from '@/lib/meetups';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/meetups?sport=&discipline=&level=&groupId=&municipalityId=&provinceCode=
 *   &near=&radiusKm=&from=&to=&timezone=&past=&going=&organized=&includeCancelled=&myGroups=
 *   &excludeGoing=&cursor=&limit=
 * `CursorPage<MeetupSummary>` sorted by start (keyset on starts_at, id; `past=true` = most recent
 * first). Without dates: what is still on. Cancelled ones only with organized=true&includeCancelled=true.
 * `myGroups=true`: upcoming, scheduled meetups of my active groups; `excludeGoing=true`: without
 * the ones I am signed up or waitlisted for.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const page = parseCursorParams(searchParams);
    if (!page) return invalidCursor();
    const parsed = await parseMeetupFilters(searchParams, { tier: 'private' });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    return ok(await searchMeetups(request.userId!, parsed.filters, page));
  } catch (error) {
    console.error('[Meetups] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/meetups — create (MeetupPayload, see parseMeetupPayload). The organiser is
 * signed up in the same transaction. 201 MeetupDetail · 400 { field, code } · 403 no_profile |
 * group_membership_required.
 */
export const POST = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const viewer = request.userId!;
    const result = await createMeetup(viewer, body);
    if (!result.ok) return failureResponse(result);
    const detail = await getMeetupDetail(viewer, result.id);
    return ok(detail, 201);
  } catch (error) {
    console.error('[Meetups] POST error:', error);
    return fail('Internal server error', 500);
  }
});
