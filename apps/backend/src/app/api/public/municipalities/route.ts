import { NextRequest } from 'next/server';
import { fail } from '@/lib/api-response';
import { handleMunicipalitiesQuery } from '@/lib/municipalities-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/municipalities — town search for sign-up and public filters.
 * ?search= | ?id= | ?lat=&lng=&radius= (see lib/municipalities-api.ts).
 */
export async function GET(request: NextRequest) {
  try {
    return await handleMunicipalitiesQuery(request.nextUrl.searchParams);
  } catch (error) {
    console.error('[Municipalities] GET error:', error);
    return fail('Internal server error', 500);
  }
}
