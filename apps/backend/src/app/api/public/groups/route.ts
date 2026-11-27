import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api-response';
import { parseGroupFilters } from '@/lib/group-api';
import { searchGroups } from '@/lib/groups';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/groups?q=&sport=&discipline=&level=&municipalityId=&provinceCode=
 *   &near=<municipalityId>&radiusKm=&cursor=&limit=
 * Public, active groups only, sorted by name; `membership` is always null.
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = await parseGroupFilters(searchParams, { allowMine: false });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    const page = parseCursorParams(searchParams, { kind: 'text' });
    if (!page) return invalidCursor();
    return ok(await searchGroups(null, parsed.filters, page));
  } catch (error) {
    console.error('[PublicGroups] GET error:', error);
    return fail('Internal server error', 500);
  }
}
