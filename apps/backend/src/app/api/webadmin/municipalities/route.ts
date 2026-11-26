import { fail } from '@/lib/api-response';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { handleMunicipalitiesQuery } from '@/lib/municipalities-api';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/municipalities — the same town search as the public API, for admins. */
export const GET = withAdmin(async (request) => {
  try {
    return await handleMunicipalitiesQuery(new URL(request.url).searchParams);
  } catch (error) {
    console.error('[WebAdmin] Municipalities error:', error);
    return fail('Internal server error', 500);
  }
});
