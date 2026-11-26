import { query } from './db';

/** Whether the user may use the admin panel: an active profile with is_admin. */
export async function isActiveAdmin(userId: string): Promise<boolean> {
  const result = await query<{ is_admin: boolean; is_active: boolean }>(
    'SELECT is_admin, is_active FROM profiles WHERE user_id = $1',
    [userId]
  );
  const row = result.rows[0];
  return Boolean(row?.is_admin && row.is_active);
}
