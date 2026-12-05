import { ADMIN_MEETUP_WHEN, ADMIN_MEETUPS_PAGE_SIZE, isMeetupStatus, isSportSlug, type AdminMeetupWhen } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { listAdminMeetups } from '@/lib/admin-meetups';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

const isWhen = (v: string): v is AdminMeetupWhen => (ADMIN_MEETUP_WHEN as readonly string[]).includes(v);

/**
 * GET /api/webadmin/meetups?search=&sport=&status=&when=upcoming|past|all&limit=&offset=
 * PaginatedData<AdminMeetup>: every meetup (private and of inactive groups too). Upcoming
 * soonest first, past / all newest first; search matches title, slug or group name.
 */
export const GET = withAdmin(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const search = (params.get('search') ?? '').trim().slice(0, 100);
    const sport = params.get('sport') || null;
    if (sport !== null && !isSportSlug(sport)) return fail('Invalid sport', 400, { field: 'sport' });
    const status = params.get('status') || null;
    if (status !== null && !isMeetupStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const when = params.get('when') || 'upcoming';
    if (!isWhen(when)) return fail('Invalid when', 400, { field: 'when' });
    const { limit, offset } = parsePagination(params, { defaultLimit: ADMIN_MEETUPS_PAGE_SIZE, maxLimit: 100 });
    return ok(await listAdminMeetups({ search, sport, status, when, limit, offset }));
  } catch (error) {
    console.error('[WebAdmin] Meetups GET error:', error);
    return fail('Internal server error', 500);
  }
});
