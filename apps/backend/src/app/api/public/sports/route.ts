import { fail, ok } from '@/lib/api-response';
import { listSports } from '@/lib/sports';

export const dynamic = 'force-dynamic';

/** GET /api/public/sports — active sports with their active disciplines, in display order. */
export async function GET() {
  try {
    return ok(await listSports());
  } catch (error) {
    console.error('[Sports] GET error:', error);
    return fail('Internal server error', 500);
  }
}
