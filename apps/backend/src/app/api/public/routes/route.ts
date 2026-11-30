import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api-response';
import { parseCursorParams } from '@/lib/pagination';
import { parseRouteFilters } from '@/lib/route-api';
import { searchRoutes } from '@/lib/routes';
import { invalidCursor } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/routes?q=&sport=&municipalityId=&near=&radiusKm=&distanceMin=&distanceMax=&cursor=&limit=
 * CursorPage<RouteSummary> of published, live routes, newest first (`mine` / `groupId` → 400).
 */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const parsed = await parseRouteFilters(params, { tier: 'public' });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    const page = parseCursorParams(params);
    if (!page) return invalidCursor();
    return ok(await searchRoutes(null, parsed.filters, page));
  } catch (error) {
    console.error('[PublicRoutes] GET error:', error);
    return fail('Internal server error', 500);
  }
}
