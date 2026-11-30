import {
  COLLAPSIBLE_NOTIFICATION_TYPES,
  NOTIFICATION_COLLAPSE_WINDOW_HOURS,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_RETENTION,
  PUSH_COLLAPSE_QUIET_SECONDS,
  type CursorPage,
  type NotificationEvent,
  type NotificationItem,
  type NotificationRelatedType,
  type NotificationType,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { cursorTimestampSql, toCursorPage, type Cursor } from './pagination';
import { iso, toUserSummary, USER_SUMMARY_COLUMNS, USER_SUMMARY_JOIN, type UserSummaryRow } from './users';

/**
 * In-app notifications. Only the type, references and `data` are stored (no translated text):
 * the web renders the message from `type`, the actor and `data`.
 *
 * `notify()` is the single entry point for every event. See docs/features/FEATURE_NOTIFICATIONS.md.
 */

/** Postgres channel the future realtime service LISTENs to. */
export const EVENTS_CHANNEL = 'ra_events';

export interface NewNotification {
  /** One recipient (`userId`) or many (`userIds`); duplicates are ignored. */
  userId?: string;
  userIds?: Iterable<string>;
  type: NotificationType;
  /** Who caused it (null for system/admin events). Never notified, and blocks are honoured. */
  actorId?: string | null;
  relatedType?: NotificationRelatedType | null;
  relatedId?: string | null;
  /** Locale-less path in the web, e.g. `/private/contacts?tab=requests`. */
  actionUrl?: string | null;
  data?: Record<string, unknown>;
}

/** A row notify() stored (inserted, or updated when it collapsed into an unread one). */
export interface DeliveredNotification {
  id: string;
  userId: string;
  type: NotificationType;
  collapsed: boolean;
  /** Queued in push_outbox for the worker (push on for the type, has a device, not a quiet collapse). */
  pushQueued: boolean;
}

const collapseHours = (type: NotificationType, relatedId: string | null) =>
  relatedId && COLLAPSIBLE_NOTIFICATION_TYPES.includes(type) ? NOTIFICATION_COLLAPSE_WINDOW_HOURS : 0;

/**
 * One statement: picks the recipients that are active, are not the actor, have in-app on for
 * the type (stored preference, else the default in $8) and have no block with the actor either
 * way; collapses into their recent unread row for the same related entity when the type allows
 * it ($9 hours, 0 = never); bulk-inserts the rest.
 *
 * Push (Block 7b, docs/features/FEATURE_PUSH.md) rides in the same statement: every stored row
 * whose recipient has `push` on for the type (stored, else the default in $10) and at least one
 * device goes into push_outbox for the worker, except a collapse into a row that was last
 * updated less than $11 seconds ago (no buzz storm during a chat burst). At most one pending
 * outbox row per notification: a repeated one refreshes it.
 */
const NOTIFY_SQL = `WITH recipients AS (
  SELECT DISTINCT r.user_id,
         CASE WHEN jsonb_typeof(rp.notification_preferences -> $2::text -> 'push') = 'boolean'
              THEN (rp.notification_preferences -> $2::text ->> 'push')::boolean
              ELSE $10::boolean END AS wants_push
  FROM unnest($1::uuid[]) AS r(user_id)
  JOIN profiles rp ON rp.user_id = r.user_id
  WHERE rp.is_active
    AND r.user_id IS DISTINCT FROM $3::uuid
    AND CASE WHEN jsonb_typeof(rp.notification_preferences -> $2::text -> 'inApp') = 'boolean'
             THEN (rp.notification_preferences -> $2::text ->> 'inApp')::boolean
             ELSE $8::boolean END
    AND ${blockedEitherWaySql('$3', 'r.user_id')}
),
collapsible AS (
  SELECT n.id, n.created_at AS previous_at
  FROM notifications n
  JOIN recipients r ON r.user_id = n.user_id
  WHERE $9::int > 0
    AND n.type = $2::text
    AND n.related_type IS NOT DISTINCT FROM $4::text
    AND n.related_id = $5::uuid
    AND NOT n.is_read
    AND n.created_at > NOW() - make_interval(hours => $9::int)
),
collapsed AS (
  UPDATE notifications n
  SET created_at = NOW(),
      actor_id = $3::uuid,
      action_url = $6::text,
      data = $7::jsonb || jsonb_build_object('count', COALESCE((n.data ->> 'count')::int, 1) + 1)
  FROM collapsible c
  WHERE n.id = c.id
  RETURNING n.id, n.user_id, c.previous_at
),
inserted AS (
  INSERT INTO notifications (user_id, type, actor_id, related_type, related_id, action_url, data)
  SELECT r.user_id, $2::text, $3::uuid, $4::text, $5::uuid, $6::text, $7::jsonb
  FROM recipients r
  WHERE NOT EXISTS (SELECT 1 FROM collapsed c WHERE c.user_id = r.user_id)
  RETURNING id, user_id
),
stored AS (
  SELECT id, user_id, false AS collapsed, NULL::timestamptz AS previous_at FROM inserted
  UNION ALL
  SELECT id, user_id, true AS collapsed, previous_at FROM collapsed
),
queued AS (
  INSERT INTO push_outbox (user_id, notification_id)
  SELECT s.user_id, s.id
  FROM stored s
  JOIN recipients r ON r.user_id = s.user_id
  WHERE r.wants_push
    AND (s.previous_at IS NULL OR s.previous_at < NOW() - make_interval(secs => $11::int))
    AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = s.user_id)
  ON CONFLICT (notification_id) WHERE next_attempt_at IS NOT NULL
  DO UPDATE SET next_attempt_at = LEAST(push_outbox.next_attempt_at, NOW())
  RETURNING notification_id
)
SELECT s.id, s.user_id, s.collapsed, (q.notification_id IS NOT NULL) AS push_queued
FROM stored s
LEFT JOIN queued q ON q.notification_id = s.id`;

/**
 * Stores a notification for each recipient (one statement, which also queues the Web Push of
 * the recipients who want it, see NOTIFY_SQL) and announces it on `ra_events`.
 * Best effort: a notification that fails never fails the action that caused it, so call it
 * after the transaction commits (or pass the transaction client: NOTIFY fires on COMMIT).
 */
export async function notify(
  input: NewNotification,
  db: Queryable = { query }
): Promise<DeliveredNotification[]> {
  try {
    const actorId = input.actorId ?? null;
    const recipients = new Set<string>(input.userIds ?? []);
    if (input.userId) recipients.add(input.userId);
    if (actorId) recipients.delete(actorId);
    if (recipients.size === 0) return [];

    const relatedId = input.relatedId ?? null;
    const result = await db.query<{ id: string; user_id: string; collapsed: boolean; push_queued: boolean }>(NOTIFY_SQL, [
      [...recipients],
      input.type,
      actorId,
      input.relatedType ?? null,
      relatedId,
      input.actionUrl ?? null,
      JSON.stringify(input.data ?? {}),
      NOTIFICATION_DEFAULTS[input.type].inApp,
      collapseHours(input.type, relatedId),
      NOTIFICATION_DEFAULTS[input.type].push,
      PUSH_COLLAPSE_QUIET_SECONDS,
    ]);
    const delivered = result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      type: input.type,
      collapsed: row.collapsed,
      pushQueued: row.push_queued === true,
    }));
    if (delivered.length === 0) return [];

    // Push needs no call here: NOTIFY_SQL already queued it in push_outbox (the worker sends).
    await publishEvents(delivered, db);
    return delivered;
  } catch (error) {
    console.error('[Notifications] Failed to create a notification:', error);
    return [];
  }
}

/** The `ra_events` payload of one delivered notification (tiny: the listener refetches). */
export const toNotificationEvent = (n: DeliveredNotification): NotificationEvent => ({
  kind: 'notification',
  userId: n.userId,
  id: n.id,
  type: n.type,
});

/** One NOTIFY per recipient, all in a single statement. */
async function publishEvents(delivered: DeliveredNotification[], db: Queryable): Promise<void> {
  await db.query('SELECT pg_notify($1, payload) FROM unnest($2::text[]) AS payload', [
    EVENTS_CHANNEL,
    delivered.map((n) => JSON.stringify(toNotificationEvent(n))),
  ]);
}

// ── Inbox ───────────────────────────────────────────────────────────────────────

interface NotificationRow {
  id: string;
  type: NotificationType;
  related_type: NotificationRelatedType | null;
  related_id: string | null;
  action_url: string | null;
  data: Record<string, unknown> | null;
  is_read: boolean;
  read_at: Date | null;
  created_at: Date;
  cursor_at: string;
  actor_visible: boolean;
}

type NotificationListRow = NotificationRow & UserSummaryRow;

function toNotificationItem(row: NotificationListRow): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    actor: row.actor_visible ? toUserSummary(row) : null,
    relatedType: row.related_type,
    relatedId: row.related_id,
    actionUrl: row.action_url,
    data: row.data ?? {},
    isRead: row.is_read,
    readAt: iso(row.read_at),
    createdAt: iso(row.created_at) as string,
  };
}

export interface ListNotificationsOptions {
  limit: number;
  cursor: Cursor | null;
  unreadOnly: boolean;
}

/**
 * The viewer's notifications, newest first (keyset on created_at, id). The actor is shown only
 * while their account is active and nobody blocked anybody.
 */
export async function listNotifications(
  userId: string,
  { limit, cursor, unreadOnly }: ListNotificationsOptions,
  db: Queryable = { query }
): Promise<CursorPage<NotificationItem>> {
  const params: unknown[] = [userId, limit + 1];
  const where = ['n.user_id = $1'];
  if (unreadOnly) where.push('NOT n.is_read');
  if (cursor) {
    params.push(cursor.k, cursor.id);
    where.push('(n.created_at, n.id) < ($3::timestamptz, $4::uuid)');
  }
  const result = await db.query<NotificationListRow>(
    `SELECT n.id, n.type, n.related_type, n.related_id, n.action_url, n.data,
            n.is_read, n.read_at, n.created_at, ${cursorTimestampSql('n.created_at')} AS cursor_at,
            (p.user_id IS NOT NULL AND p.is_active AND ${blockedEitherWaySql('$1', 'p.user_id')}) AS actor_visible,
            ${USER_SUMMARY_COLUMNS}
     FROM notifications n
     LEFT JOIN profiles p ON p.user_id = n.actor_id
     ${USER_SUMMARY_JOIN}
     WHERE ${where.join(' AND ')}
     ORDER BY n.created_at DESC, n.id DESC
     LIMIT $2`,
    params
  );
  return toCursorPage(result.rows, limit, toNotificationItem, (row) => ({ k: row.cursor_at, id: row.id }));
}

export async function countUnreadNotifications(userId: string, db: Queryable = { query }): Promise<number> {
  const result = await db.query<{ count: string }>(
    'SELECT COUNT(*) AS count FROM notifications WHERE user_id = $1 AND NOT is_read',
    [userId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

/** Marks one of the viewer's notifications read or unread. Null when it is not theirs. */
export async function setNotificationRead(
  userId: string,
  id: string,
  read: boolean,
  db: Queryable = { query }
): Promise<{ id: string; isRead: boolean; readAt: string | null } | null> {
  const result = await db.query<{ id: string; is_read: boolean; read_at: Date | null }>(
    `UPDATE notifications
     SET is_read = $3, read_at = CASE WHEN $3 THEN COALESCE(read_at, NOW()) ELSE NULL END
     WHERE id = $1 AND user_id = $2
     RETURNING id, is_read, read_at`,
    [id, userId, read]
  );
  const row = result.rows[0];
  return row ? { id: row.id, isRead: row.is_read, readAt: iso(row.read_at) } : null;
}

/**
 * Marks every unread notification read. With `before` (the newest `createdAt` the client has
 * seen), anything that arrived or collapsed after it stays unread. `createdAt` has millisecond
 * precision and the column microseconds, hence the extra millisecond.
 */
export async function markAllNotificationsRead(
  userId: string,
  before: Date | null,
  db: Queryable = { query }
): Promise<number> {
  const params: unknown[] = [userId];
  let extra = '';
  if (before) {
    params.push(before.toISOString());
    extra = " AND created_at < $2::timestamptz + interval '1 millisecond'";
  }
  const result = await db.query(
    `UPDATE notifications SET is_read = true, read_at = NOW()
     WHERE user_id = $1 AND NOT is_read${extra}`,
    params
  );
  return result.rowCount ?? 0;
}

/** Deletes one of the viewer's notifications. False when it is not theirs. */
export async function deleteNotification(userId: string, id: string, db: Queryable = { query }): Promise<boolean> {
  const result = await db.query('DELETE FROM notifications WHERE id = $1 AND user_id = $2', [id, userId]);
  return (result.rowCount ?? 0) > 0;
}

// ── Retention (for the worker) ──────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;
export const PRUNE_BATCH_SIZE = 5000;

/**
 * Deletes read notifications older than 90 days and unread ones older than 180 (by
 * `created_at`), in batches so a big backlog never holds long locks. Returns how many went.
 */
export async function pruneOldNotifications(
  now: Date,
  db: Queryable = { query },
  batchSize = PRUNE_BATCH_SIZE
): Promise<number> {
  const readBefore = new Date(now.getTime() - NOTIFICATION_RETENTION.readDays * DAY_MS).toISOString();
  const unreadBefore = new Date(now.getTime() - NOTIFICATION_RETENTION.unreadDays * DAY_MS).toISOString();
  let total = 0;
  for (;;) {
    const result = await db.query(
      `DELETE FROM notifications WHERE id IN (
         SELECT id FROM notifications
         WHERE (is_read AND created_at < $1::timestamptz) OR (NOT is_read AND created_at < $2::timestamptz)
         LIMIT $3)`,
      [readBefore, unreadBefore, batchSize]
    );
    const deleted = result.rowCount ?? 0;
    total += deleted;
    if (deleted < batchSize) return total;
  }
}
