import { fail, ok } from '@/lib/api-response';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { listSports } from '@/lib/sports';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/sports — the whole catalogue, inactive sports and disciplines included. */
export const GET = withAdmin(async () => {
  try {
    return ok(await listSports({ includeInactive: true }));
  } catch (error) {
    console.error('[WebAdmin] Sports error:', error);
    return fail('Internal server error', 500);
  }
});
