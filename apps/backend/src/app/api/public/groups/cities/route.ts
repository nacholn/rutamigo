import { fail, ok } from '@/lib/api-response';
import { listCitiesWithGroups } from '@/lib/municipalities';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/groups/cities — towns with active public groups and how many, by province
 * then name: the city directory of the web (/es/grupos/ciudades). No parameters.
 */
export async function GET() {
  try {
    return ok(await listCitiesWithGroups());
  } catch (error) {
    console.error('[PublicGroupCities] GET error:', error);
    return fail('Internal server error', 500);
  }
}
