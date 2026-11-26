import { NextRequest } from 'next/server';
import { fail, ok, readJson } from '@/lib/api-response';
import { isActiveAdmin } from '@/lib/admin-session';
import { createSupabaseAnonClient } from '@/lib/supabase-admin';
import { isValidEmail } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webadmin/auth/login — the only /api/webadmin route without withAdmin.
 * Signs in with Supabase and only hands the session back to active admins.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await readJson<{ email?: unknown; password?: unknown }>(request);
    if (!body || !isValidEmail(body.email) || typeof body.password !== 'string' || !body.password) {
      return fail('Email and password are required', 400);
    }

    const { data, error } = await createSupabaseAnonClient().auth.signInWithPassword({
      email: body.email.trim().toLowerCase(),
      password: body.password,
    });
    if (error || !data.user || !data.session) return fail('Invalid email or password', 401);

    if (!(await isActiveAdmin(data.user.id))) return fail('Access denied', 403);

    return ok({
      user: { id: data.user.id, email: data.user.email },
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
        user: { id: data.user.id, email: data.user.email },
      },
    });
  } catch (error) {
    console.error('[WebAdmin] Login error:', error);
    return fail('Internal server error', 500);
  }
}
