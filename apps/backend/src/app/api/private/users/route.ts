import { isMunicipalityId, SPORT_SLUGS, type SportSlug } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';
import { MAX_NAME_QUERY_LENGTH, searchUsers } from '@/lib/users';

export const dynamic = 'force-dynamic';

const isSport = (value: string): value is SportSlug => SPORT_SLUGS.includes(value as SportSlug);

/**
 * GET /api/private/users?q=&sport=&municipalityId=&cursor=&limit= — people search by name
 * (accent-insensitive), sport and town, sorted by name. Never yourself, inactive accounts or
 * anyone blocked either way. Each item carries the relationship (friends, pending_…, none).
 */
export const GET = withAuth(async (request) => {
  try {
    const searchParams = request.nextUrl.searchParams;
    const q = searchParams.get('q');
    if (q !== null && q.length > MAX_NAME_QUERY_LENGTH) return fail('Search too long', 400, { field: 'q' });
    const sport = searchParams.get('sport') || null;
    if (sport !== null && !isSport(sport)) return fail('Invalid sport', 400, { field: 'sport' });
    const municipalityId = searchParams.get('municipalityId') || null;
    if (municipalityId !== null && !isMunicipalityId(municipalityId)) {
      return fail('Invalid municipality', 400, { field: 'municipalityId' });
    }
    const page = parseCursorParams(searchParams, { kind: 'text' });
    if (!page) return invalidCursor();

    return ok(await searchUsers(request.userId!, { q, sport, municipalityId }, page));
  } catch (error) {
    console.error('[Users] GET error:', error);
    return fail('Internal server error', 500);
  }
});
