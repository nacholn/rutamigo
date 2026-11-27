import type { BlockState } from '@rutamigo/config';
import { query, type Queryable } from './db';

/**
 * Central blocking rules. A block hides both people from each other everywhere: every query
 * that lists or shows users must use `blockedEitherWaySql`, and every action between two
 * people must check `isBlockedEitherWay` (answering "user not available", never "blocked").
 */

const PARAM_RE = /^\$\d+$/;
const COLUMN_RE = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

/**
 * SQL condition that is true when neither person blocked the other. `viewerParam` is the
 * placeholder holding the viewer's id (`'$1'`), `otherColumn` the column with the other
 * person's id (`'p.user_id'`). Both are code, never user input, and are checked anyway.
 */
export function blockedEitherWaySql(viewerParam: string, otherColumn: string): string {
  if (!PARAM_RE.test(viewerParam)) throw new Error('blockedEitherWaySql: invalid placeholder');
  if (!COLUMN_RE.test(otherColumn)) throw new Error('blockedEitherWaySql: invalid column');
  return `NOT EXISTS (SELECT 1 FROM blocked_users bu
      WHERE (bu.blocker_id = ${viewerParam}::uuid AND bu.blocked_id = ${otherColumn})
         OR (bu.blocker_id = ${otherColumn} AND bu.blocked_id = ${viewerParam}::uuid))`;
}

/** Whether either person blocked the other. */
export async function isBlockedEitherWay(
  a: string,
  b: string,
  db: Queryable = { query }
): Promise<boolean> {
  const result = await db.query(
    `SELECT 1 FROM blocked_users
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
     LIMIT 1`,
    [a, b]
  );
  return (result.rowCount ?? result.rows.length) > 0;
}

/** Block state seen by `viewer`. If both blocked each other, blocked_by_me wins (so they can unblock). */
export async function getBlockState(
  viewer: string,
  other: string,
  db: Queryable = { query }
): Promise<BlockState> {
  const result = await db.query<{ by_me: boolean; me: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2) AS by_me,
            EXISTS (SELECT 1 FROM blocked_users WHERE blocker_id = $2 AND blocked_id = $1) AS me`,
    [viewer, other]
  );
  const row = result.rows[0];
  if (row?.by_me) return 'blocked_by_me';
  if (row?.me) return 'blocked_me';
  return 'none';
}

/**
 * Blocks `other`: in one transaction removes the friendship and every pending request both
 * ways (and their notifications), then inserts the block. Idempotent.
 */
export async function blockUser(client: Queryable, blocker: string, blocked: string): Promise<void> {
  await client.query(
    `DELETE FROM friendships
     WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`,
    [blocker, blocked]
  );
  await client.query(
    `DELETE FROM friend_requests
     WHERE status = 'pending'
       AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
    [blocker, blocked]
  );
  await client.query(
    `DELETE FROM notifications
     WHERE type IN ('friend_request', 'friend_accepted')
       AND ((user_id = $1 AND actor_id = $2) OR (user_id = $2 AND actor_id = $1))`,
    [blocker, blocked]
  );
  await client.query(
    `INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2)
     ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
    [blocker, blocked]
  );
}

/** Removes the block (idempotent). Returns whether there was one. */
export async function unblockUser(blocker: string, blocked: string): Promise<boolean> {
  const result = await query('DELETE FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2', [
    blocker,
    blocked,
  ]);
  return (result.rowCount ?? 0) > 0;
}
