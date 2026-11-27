import { fail, ok } from '@/lib/api-response';
import { parseGroupFilters } from '@/lib/group-api';
import { searchGroups } from '@/lib/groups';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/groups?q=&sport=&discipline=&level=&municipalityId=&provinceCode=
 *   &near=<municipalityId>&radiusKm=&mine=true&cursor=&limit=
 * Groups I can see (public ones, plus private ones I belong to or am invited to), sorted by
 * name, each with my membership. `mine=true` → only my active groups.
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = await parseGroupFilters(searchParams, { allowMine: true });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    const page = parseCursorParams(searchParams, { kind: 'text' });
    if (!page) return invalidCursor();
    return ok(await searchGroups(request.userId!, parsed.filters, page));
  } catch (error) {
    console.error('[Groups] GET error:', error);
    return fail('Internal server error', 500);
  }
});
