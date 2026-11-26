import { query } from '@/lib/db';
import { ok } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

/** GET /api/public/health — liveness plus a database round trip (used by the deploy check). */
export async function GET() {
  let database: 'up' | 'down' = 'up';
  try {
    await query('SELECT 1');
  } catch (error) {
    console.error('[Health] Database check failed:', error);
    database = 'down';
  }

  return ok(
    {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      commit: process.env.GIT_SHA || 'dev',
      timestamp: new Date().toISOString(),
    },
    database === 'up' ? 200 : 503
  );
}
