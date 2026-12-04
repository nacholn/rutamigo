import {
  FRIEND_REQUEST_COOLDOWN_DAYS,
  type CursorPage,
  type Friend,
  type FriendRequestAction,
  type FriendRequestDirection,
  type FriendRequestItem,
  type FriendRequestStatus,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { blockedEitherWaySql, isBlockedEitherWay } from './blocks';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import { acceptsFriendRequestFrom } from './privacy';
import {
  getProfileStates,
  iso,
  nameMatchesSql,
  namePattern,
  toUserSummary,
  USER_SUMMARY_COLUMNS,
  USER_SUMMARY_JOIN,
  type UserSummaryRow,
} from './users';

/**
 * Friendship requests and friendships. friendships stores both directions (A→B and B→A);
 * every write between two people takes a transaction-scoped advisory lock on the pair, so two
 * crossed requests sent at the same time end in one friendship instead of two pending rows.
 */

/** Serialises writes between two people until the transaction ends. */
export async function lockPair(client: Queryable, a: string, b: string): Promise<void> {
  const key = `social:${[a, b].sort().join(':')}`;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
}

async function insertFriendship(client: Queryable, a: string, b: string): Promise<void> {
  await client.query(
    `INSERT INTO friendships (user_id, friend_id) VALUES ($1, $2), ($2, $1)
     ON CONFLICT (user_id, friend_id) DO NOTHING`,
    [a, b]
  );
}

export async function areFriends(a: string, b: string, db: Queryable = { query }): Promise<boolean> {
  const result = await db.query('SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2', [
    a,
    b,
  ]);
  return (result.rowCount ?? result.rows.length) > 0;
}

// ── Sending ────────────────────────────────────────────────────────────────────

export type SendOutcome =
  | { kind: 'no_profile' }
  | { kind: 'unavailable' }
  | { kind: 'already_friends' }
  | { kind: 'closed' }
  | { kind: 'cooldown'; retryAfter: string }
  | { kind: 'existing'; requestId: string }
  | { kind: 'created'; requestId: string }
  | { kind: 'auto_accepted'; requestId: string };

/**
 * viewer → target. Unavailable when the target does not exist, is inactive or deleted, or either
 * blocked the other. A pending request from the target is accepted instead (crossed requests,
 * whatever the target's privacy: they asked first). Otherwise the target's friend_requests_from
 * applies (lib/privacy.ts): `closed` when it does not let the viewer ask.
 */
export async function sendFriendRequest(viewer: string, target: string): Promise<SendOutcome> {
  return withTransaction(async (client) => {
    await lockPair(client, viewer, target);

    const profiles = await getProfileStates([viewer, target], client);
    if (!profiles.has(viewer)) return { kind: 'no_profile' };
    if (!profiles.get(target)?.isActive) return { kind: 'unavailable' };
    if (await isBlockedEitherWay(viewer, target, client)) return { kind: 'unavailable' };
    if (await areFriends(viewer, target, client)) return { kind: 'already_friends' };

    const pending = await client.query<{ id: string; requester_id: string }>(
      `SELECT id, requester_id FROM friend_requests
       WHERE status = 'pending'
         AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
      [viewer, target]
    );
    const mine = pending.rows.find((r) => r.requester_id === viewer);
    if (mine) return { kind: 'existing', requestId: mine.id };

    const theirs = pending.rows.find((r) => r.requester_id === target);
    if (theirs) {
      await client.query(
        `UPDATE friend_requests SET status = 'accepted', responded_at = NOW() WHERE id = $1`,
        [theirs.id]
      );
      await insertFriendship(client, viewer, target);
      return { kind: 'auto_accepted', requestId: theirs.id };
    }

    if (!(await acceptsFriendRequestFrom(viewer, target, client))) return { kind: 'closed' };

    const last = await client.query<{ in_cooldown: boolean; retry_after: Date }>(
      `SELECT (status = 'rejected'
               AND COALESCE(responded_at, updated_at) > NOW() - make_interval(days => $3::int)) AS in_cooldown,
              COALESCE(responded_at, updated_at) + make_interval(days => $3::int) AS retry_after
       FROM friend_requests
       WHERE requester_id = $1 AND addressee_id = $2 AND status <> 'pending'
       ORDER BY created_at DESC
       LIMIT 1`,
      [viewer, target, FRIEND_REQUEST_COOLDOWN_DAYS]
    );
    if (last.rows[0]?.in_cooldown) {
      return { kind: 'cooldown', retryAfter: iso(last.rows[0].retry_after) as string };
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO friend_requests (requester_id, addressee_id) VALUES ($1, $2) RETURNING id`,
      [viewer, target]
    );
    return { kind: 'created', requestId: inserted.rows[0].id };
  });
}

// ── Answering and cancelling ───────────────────────────────────────────────────

export type RespondOutcome =
  | { kind: 'not_found' }
  | { kind: 'not_addressee' }
  | { kind: 'not_pending'; status: FriendRequestStatus }
  | { kind: 'unavailable' }
  | {
      kind: 'done';
      requesterId: string;
      status: Exclude<FriendRequestStatus, 'pending'>;
      respondedAt: string;
      /** false when the same answer had already been given (idempotent repeat). */
      changed: boolean;
    };

interface RequestRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendRequestStatus;
  responded_at: Date | null;
}

/**
 * Only the addressee answers, only a pending request. Accepting creates the friendship and
 * marks the request in the same transaction. Repeating the same answer is a no-op (200).
 */
export async function respondToFriendRequest(
  viewer: string,
  requestId: string,
  action: FriendRequestAction
): Promise<RespondOutcome> {
  return withTransaction(async (client) => {
    const found = await client.query<RequestRow>(
      'SELECT id, requester_id, addressee_id, status, responded_at FROM friend_requests WHERE id = $1',
      [requestId]
    );
    const peek = found.rows[0];
    // Someone else's request is indistinguishable from a missing one.
    if (!peek || (peek.addressee_id !== viewer && peek.requester_id !== viewer)) {
      return { kind: 'not_found' };
    }
    if (peek.addressee_id !== viewer) return { kind: 'not_addressee' };

    await lockPair(client, peek.requester_id, viewer);
    const locked = await client.query<RequestRow>(
      'SELECT id, requester_id, addressee_id, status, responded_at FROM friend_requests WHERE id = $1 FOR UPDATE',
      [requestId]
    );
    const request = locked.rows[0];
    if (!request) return { kind: 'not_found' };

    const wanted = action === 'accept' ? 'accepted' : 'rejected';
    if (request.status !== 'pending') {
      if (request.status === wanted) {
        return {
          kind: 'done',
          requesterId: request.requester_id,
          status: wanted,
          respondedAt: iso(request.responded_at) as string,
          changed: false,
        };
      }
      return { kind: 'not_pending', status: request.status };
    }

    if (action === 'accept' && (await isBlockedEitherWay(viewer, request.requester_id, client))) {
      return { kind: 'unavailable' };
    }

    const updated = await client.query<{ responded_at: Date }>(
      `UPDATE friend_requests SET status = $2, responded_at = NOW() WHERE id = $1 RETURNING responded_at`,
      [requestId, wanted]
    );
    if (action === 'accept') await insertFriendship(client, viewer, request.requester_id);

    return {
      kind: 'done',
      requesterId: request.requester_id,
      status: wanted,
      respondedAt: iso(updated.rows[0].responded_at) as string,
      changed: true,
    };
  });
}

export type CancelOutcome = 'cancelled' | 'not_pending' | 'none';

/**
 * The requester withdraws a pending request (the row goes away with its notification).
 * Idempotent: a request that is already gone answers 'none'.
 */
export async function cancelFriendRequest(viewer: string, requestId: string): Promise<CancelOutcome> {
  return withTransaction(async (client) => {
    const deleted = await client.query(
      `DELETE FROM friend_requests WHERE id = $1 AND requester_id = $2 AND status = 'pending'`,
      [requestId, viewer]
    );
    if ((deleted.rowCount ?? 0) > 0) {
      await client.query(
        `DELETE FROM notifications WHERE type = 'friend_request' AND related_type = 'friend_request' AND related_id = $1`,
        [requestId]
      );
      return 'cancelled';
    }
    const answered = await client.query(
      'SELECT 1 FROM friend_requests WHERE id = $1 AND requester_id = $2',
      [requestId, viewer]
    );
    return (answered.rowCount ?? answered.rows.length) > 0 ? 'not_pending' : 'none';
  });
}

// ── Reading ────────────────────────────────────────────────────────────────────

interface RequestListRow extends UserSummaryRow {
  id: string;
  status: FriendRequestStatus;
  created_at: Date;
  responded_at: Date | null;
  cursor_k: string;
}

/** Column of friend_requests holding the viewer / the other person, per direction (whitelist). */
const DIRECTION_COLUMNS = {
  received: { mine: 'addressee_id', other: 'requester_id' },
  sent: { mine: 'requester_id', other: 'addressee_id' },
} as const satisfies Record<FriendRequestDirection, { mine: string; other: string }>;

const toRequestItem =
  (direction: FriendRequestDirection) =>
  (row: RequestListRow): FriendRequestItem => ({
    id: row.id,
    status: row.status,
    direction,
    createdAt: iso(row.created_at) as string,
    respondedAt: iso(row.responded_at),
    user: toUserSummary(row),
  });

/** Pending requests received or sent, newest first, hiding inactive and blocked people. */
export async function listFriendRequests(
  viewer: string,
  direction: FriendRequestDirection,
  { limit, cursor }: CursorParams
): Promise<CursorPage<FriendRequestItem>> {
  const { mine, other } = DIRECTION_COLUMNS[direction];
  const result = await query<RequestListRow>(
    `SELECT fr.id, fr.status, fr.created_at, fr.responded_at,
            ${cursorTimestampSql('fr.created_at')} AS cursor_k,
            ${USER_SUMMARY_COLUMNS}
     FROM friend_requests fr
     JOIN profiles p ON p.user_id = fr.${other} AND p.is_active
     ${USER_SUMMARY_JOIN}
     WHERE fr.${mine} = $1
       AND fr.status = 'pending'
       AND ${blockedEitherWaySql('$1', 'p.user_id')}
       AND ($2::timestamptz IS NULL OR (fr.created_at, fr.id) < ($2::timestamptz, $3::uuid))
     ORDER BY fr.created_at DESC, fr.id DESC
     LIMIT $4`,
    [viewer, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(result.rows, limit, toRequestItem(direction), (row) => ({
    k: row.cursor_k,
    id: row.id,
  }));
}

/** One request as seen by `viewer` (who must be one of its two people). */
export async function getFriendRequestItem(
  viewer: string,
  requestId: string
): Promise<FriendRequestItem | null> {
  const result = await query<RequestListRow & { direction: FriendRequestDirection }>(
    `SELECT fr.id, fr.status, fr.created_at, fr.responded_at, '' AS cursor_k,
            CASE WHEN fr.addressee_id = $2 THEN 'received' ELSE 'sent' END AS direction,
            ${USER_SUMMARY_COLUMNS}
     FROM friend_requests fr
     JOIN profiles p ON p.user_id = CASE WHEN fr.addressee_id = $2 THEN fr.requester_id
                                         ELSE fr.addressee_id END
     ${USER_SUMMARY_JOIN}
     WHERE fr.id = $1 AND (fr.requester_id = $2 OR fr.addressee_id = $2)`,
    [requestId, viewer]
  );
  const row = result.rows[0];
  return row ? toRequestItem(row.direction)(row) : null;
}

/** Pending requests received from active people who are not blocked either way. */
export async function countReceivedRequests(viewer: string): Promise<number> {
  const result = await query<{ count: string }>(
    `SELECT COUNT(*) AS count
     FROM friend_requests fr
     JOIN profiles p ON p.user_id = fr.requester_id AND p.is_active
     WHERE fr.addressee_id = $1
       AND fr.status = 'pending'
       AND ${blockedEitherWaySql('$1', 'p.user_id')}`,
    [viewer]
  );
  return Number(result.rows[0]?.count ?? 0);
}

interface FriendRow extends UserSummaryRow {
  friends_since: Date;
}

/**
 * Friends of `owner` seen by `viewer`, by name (keyset on name, user_id). Inactive people and
 * anyone blocked either way with the viewer are left out. `q` filters by name.
 */
export async function listFriends(
  viewer: string,
  owner: string,
  q: string | null,
  { limit, cursor }: CursorParams
): Promise<CursorPage<Friend>> {
  const result = await query<FriendRow>(
    `SELECT f.created_at AS friends_since, ${USER_SUMMARY_COLUMNS}
     FROM friendships f
     JOIN profiles p ON p.user_id = f.friend_id AND p.is_active
     ${USER_SUMMARY_JOIN}
     WHERE f.user_id = $2
       AND ${blockedEitherWaySql('$1', 'p.user_id')}
       AND ($3::text IS NULL OR ${nameMatchesSql('p.name', '$3')})
       AND ($4::text IS NULL OR (p.name, p.user_id) > ($4::text, $5::uuid))
     ORDER BY p.name, p.user_id
     LIMIT $6`,
    [viewer, owner, namePattern(q), cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(
    result.rows,
    limit,
    (row) => ({ ...toUserSummary(row), friendsSince: iso(row.friends_since) as string }),
    (row) => ({ k: row.name, id: row.user_id })
  );
}

/** Ends the friendship both ways (idempotent). Returns whether there was one. */
export async function removeFriend(viewer: string, other: string): Promise<boolean> {
  const result = await query(
    `DELETE FROM friendships
     WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`,
    [viewer, other]
  );
  return (result.rowCount ?? 0) > 0;
}
