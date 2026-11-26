import type { AdminUserStatus } from '@rutamigo/config';

export const USERS_PAGE_SIZE = 25;

/** Query string of GET /api/webadmin/users. */
export function usersQuery({
  search,
  status,
  offset,
}: {
  search: string;
  status: AdminUserStatus;
  offset: number;
}): string {
  const params = new URLSearchParams({ limit: String(USERS_PAGE_SIZE), offset: String(offset) });
  if (search.trim()) params.set('search', search.trim());
  if (status !== 'all') params.set('status', status);
  return params.toString();
}
