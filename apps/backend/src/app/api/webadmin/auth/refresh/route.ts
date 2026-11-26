import { NextRequest } from 'next/server';
import { fail, ok, readJson } from '@/lib/api-response';
import { isActiveAdmin } from '@/lib/admin-session';
import { createSupabaseAnonClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webadmin/auth/refresh — { refresh_token } → new session.
 * Public by necessity (the access token has expired), but it re-checks that the user is
 * still an active admin before returning anything.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await readJson<{ refresh_token?: unknown }>(request);
    if (!body || typeof body.refresh_token !== 'string' || !body.refresh_token) {
      return fail('Refresh token is required', 400);
    }

    const { data, error } = await createSupabaseAnonClient().auth.refreshSession({
      refresh_token: body.refresh_token,
    });
    if (error || !data.session || !data.user) return fail('Invalid or expired refresh token', 401);

    if (!(await isActiveAdmin(data.user.id))) return fail('Access denied', 403);

    return ok({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
      user: { id: data.user.id, email: data.user.email },
    });
  } catch (error) {
    console.error('[WebAdmin] Refresh error:', error);
    return fail('Internal server error', 500);
  }
}
