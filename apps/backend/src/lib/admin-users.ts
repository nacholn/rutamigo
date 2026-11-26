import type { AdminUser, AdminUserStatus, PaginatedData } from '@rutamigo/config';
import { query } from './db';

interface AdminUserRow {
  user_id: string;
  email: string;
  name: string;
  municipality_id: string | null;
  municipality_name: string | null;
  province_name: string | null;
  sports: AdminUser['sports'];
  is_admin: boolean;
  is_active: boolean;
  last_login_at: Date | null;
  created_at: Date;
  total: string;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function toAdminUser(row: AdminUserRow): AdminUser {
  return {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    municipality: row.municipality_id
      ? { id: row.municipality_id, name: row.municipality_name ?? '', provinceName: row.province_name ?? '' }
      : null,
    sports: row.sports,
    isAdmin: row.is_admin,
    isActive: row.is_active,
    lastLoginAt: iso(row.last_login_at),
    createdAt: iso(row.created_at) as string,
  };
}

/** LIKE pattern that matches `text` literally (its %, _ and \ are escaped). */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/**
 * Users for the admin panel, newest first. `search` matches name or email (case-insensitive,
 * literal); `status` filters active or blocked accounts.
 */
export async function listAdminUsers({
  search,
  status,
  limit,
  offset,
}: {
  search: string;
  status: AdminUserStatus;
  limit: number;
  offset: number;
}): Promise<PaginatedData<AdminUser>> {
  const pattern = search ? containsPattern(search) : null;
  const active = status === 'all' ? null : status === 'active';

  const result = await query<AdminUserRow>(
    `SELECT p.user_id, p.email, p.name, p.municipality_id,
            m.name AS municipality_name, m.province_name,
            COALESCE(
              (SELECT array_agg(ps.sport ORDER BY ps.is_primary DESC, ps.sport)
               FROM profile_sports ps WHERE ps.user_id = p.user_id),
              '{}'
            ) AS sports,
            p.is_admin, p.is_active, p.last_login_at, p.created_at,
            COUNT(*) OVER () AS total
     FROM profiles p
     LEFT JOIN municipalities m ON m.id = p.municipality_id
     WHERE ($1::text IS NULL OR p.name ILIKE $1 OR p.email ILIKE $1)
       AND ($2::boolean IS NULL OR p.is_active = $2)
     ORDER BY p.created_at DESC, p.user_id
     LIMIT $3 OFFSET $4`,
    [pattern, active, limit, offset]
  );

  return {
    items: result.rows.map(toAdminUser),
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    limit,
    offset,
  };
}

/** Blocks or unblocks an account. Returns false when the user has no profile. */
export async function setUserActive(userId: string, isActive: boolean): Promise<boolean> {
  const result = await query('UPDATE profiles SET is_active = $2 WHERE user_id = $1', [
    userId,
    isActive,
  ]);
  return (result.rowCount ?? 0) > 0;
}
