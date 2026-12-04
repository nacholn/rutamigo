import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../supabase-admin';
import { query } from '../db';
import { fail } from '../api-response';

export interface AuthenticatedRequest extends NextRequest {
  userId?: string;
  userEmail?: string;
}

/** What our handlers receive: the dynamic segments, already resolved. */
export interface RouteContext {
  params: Record<string, string>;
}

/** What Next.js passes to route handlers. Since Next 15 `params` is a Promise. */
export interface NextRouteContext {
  params: Promise<Record<string, string>>;
}

export type RouteHandler = (
  req: AuthenticatedRequest,
  context: RouteContext
) => Promise<NextResponse>;

/** The exported route handler: awaits Next's params once, so handlers stay synchronous-friendly. */
export type NextRouteHandler = (
  req: AuthenticatedRequest,
  context: NextRouteContext
) => Promise<NextResponse>;

/**
 * last_seen_at  = last activity (written at most every 5 minutes per user).
 * last_login_at = last access: bumped when the user comes back after 30+ minutes idle.
 * user_activity_days = the local day (Europe/Madrid) of that write, for the monthly rankings'
 * "active days". Same statement and same 5-minute throttle: one round trip, and the INSERT
 * only runs when the UPDATE did (a conflicting day is a no-op).
 */
export const ACTIVITY_UPDATE_SQL = `WITH touched AS (
   UPDATE profiles SET
     last_login_at = CASE
       WHEN last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '30 minutes'
       THEN NOW() ELSE last_login_at END,
     last_seen_at = NOW()
   WHERE user_id = $1
     AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '5 minutes')
   RETURNING user_id
 )
 INSERT INTO user_activity_days (user_id, day)
 SELECT user_id, (NOW() AT TIME ZONE 'Europe/Madrid')::date FROM touched
 ON CONFLICT DO NOTHING`;

/**
 * Why the account may not use the API: `blocked` (profiles.is_active = false, set from the admin
 * panel) or `deleted` (profiles.deleted_at, the person asked to delete it). A deleted profile is
 * always inactive (CHECK profiles_deleted_inactive), so the deletion is only looked up for
 * inactive accounts and active people still pay a single query. No profile yet (registration in
 * progress) is fine. A database error never locks people out: the handler itself will fail if the
 * database is really down.
 */
async function accountRestriction(userId: string): Promise<'deleted' | 'blocked' | null> {
  let inactive = false;
  try {
    const result = await query<{ is_active: boolean }>(
      'SELECT is_active FROM profiles WHERE user_id = $1',
      [userId]
    );
    inactive = result.rows[0]?.is_active === false;
  } catch (error) {
    console.error('[withAuth] Failed to check the account status:', error);
    return null;
  }
  if (!inactive) return null;
  try {
    const deleted = await query<{ deleted: boolean }>(
      'SELECT deleted_at IS NOT NULL AS deleted FROM profiles WHERE user_id = $1',
      [userId]
    );
    return deleted.rows[0]?.deleted === true ? 'deleted' : 'blocked';
  } catch (error) {
    console.error('[withAuth] Failed to check the account deletion:', error);
    return 'blocked';
  }
}

/**
 * Verifies the Supabase JWT in `Authorization: Bearer <token>` and puts the user id and
 * email on the request. Blocked accounts get 403 (blocked), deleted ones 403 (account_deleted). Every /api/private/* handler is wrapped in this.
 */
export function withAuth(handler: RouteHandler): NextRouteHandler {
  return async (req, context) => {
    try {
      const authHeader = req.headers.get('authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return fail('Missing or invalid authorization header', 401);
      }

      const token = authHeader.substring(7);
      const {
        data: { user },
        error,
      } = await getSupabaseAdmin().auth.getUser(token);

      if (error || !user) {
        return fail('Invalid or expired token', 401);
      }

      const restriction = await accountRestriction(user.id);
      if (restriction === 'deleted') {
        return fail('Account deleted', 403, { reason: 'account_deleted' });
      }
      if (restriction === 'blocked') {
        return fail('Account blocked', 403, { reason: 'blocked' });
      }

      req.userId = user.id;
      req.userEmail = user.email;

      // Activity tracking never blocks or fails the request.
      query(ACTIVITY_UPDATE_SQL, [user.id]).catch((err) => {
        console.error('[withAuth] Failed to update user activity:', err);
      });

      const params = (await context?.params) ?? {};
      return handler(req, { params });
    } catch (error) {
      console.error('[withAuth] Authentication error:', error);
      return fail('Authentication failed', 401);
    }
  };
}
