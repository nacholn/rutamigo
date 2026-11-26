import { query } from '../db';
import { fail } from '../api-response';
import { withAuth, type NextRouteHandler, type RouteHandler } from './withAuth';

/**
 * Admin-only routes (/api/webadmin/*): a valid JWT plus an active profile with is_admin.
 */
export function withAdmin(handler: RouteHandler): NextRouteHandler {
  return withAuth(async (req, context) => {
    try {
      const result = await query<{ is_admin: boolean; is_active: boolean }>(
        'SELECT is_admin, is_active FROM profiles WHERE user_id = $1',
        [req.userId]
      );

      const profile = result.rows[0];
      if (!profile || !profile.is_admin || !profile.is_active) {
        return fail('Access denied. Admin privileges required.', 403);
      }

      return handler(req, context);
    } catch (error) {
      console.error('[withAdmin] Authorization error:', error);
      return fail('Authorization failed', 500);
    }
  });
}
