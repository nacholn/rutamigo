import { fail, ok } from '@/lib/api-response';
import { parseGroupFilters, parseGroupPage, parseGroupSort } from '@/lib/group-api';
import { searchGroups } from '@/lib/groups';
import { withAuth } from '@/lib/middleware/withAuth';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/groups?q=&sport=&discipline=&level=&municipalityId=&provinceCode=
 *   &near=<municipalityId>&radiusKm=&mine=true&sort=name|members&cursor=&limit=
 * Groups I can see (public ones, plus private ones I belong to or am invited to), each with my
 * membership, sorted by name (default) or by members (most first, then name); a cursor only
 * works with the sort it came from. `mine=true` → only my active groups.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = await parseGroupFilters(searchParams, { allowMine: true });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    const sort = parseGroupSort(searchParams);
    if (!sort) return fail('Invalid filter', 400, { field: 'sort' });
    const page = parseGroupPage(searchParams, sort);
    if (!page) return invalidCursor();
    return ok(await searchGroups(request.userId!, parsed.filters, page, sort));
  } catch (error) {
    console.error('[Groups] GET error:', error);
    return fail('Internal server error', 500);
  }
});
