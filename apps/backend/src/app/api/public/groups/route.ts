import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api-response';
import { parseGroupFilters, parseGroupPage, parseGroupSort } from '@/lib/group-api';
import { searchGroups } from '@/lib/groups';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/groups?q=&sport=&discipline=&level=&municipalityId=&provinceCode=
 *   &near=<municipalityId>&radiusKm=&sort=name|members&cursor=&limit=
 * Public, active groups only, sorted by name (default) or by members (most first, then name);
 * a cursor only works with the sort it came from. `membership` is always null.
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = await parseGroupFilters(searchParams, { allowMine: false });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    const sort = parseGroupSort(searchParams);
    if (!sort) return fail('Invalid filter', 400, { field: 'sort' });
    const page = parseGroupPage(searchParams, sort);
    if (!page) return invalidCursor();
    return ok(await searchGroups(null, parsed.filters, page, sort));
  } catch (error) {
    console.error('[PublicGroups] GET error:', error);
    return fail('Internal server error', 500);
  }
}
