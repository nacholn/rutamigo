import type { QueryResult, QueryResultRow } from 'pg';
import type { ChatSender, ConversationKind, MessageKind, SystemMessageCode } from '@rutamigo/config';

/** Anything that runs a parameterized query (a pg Pool in production). */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<R>>;
}

export type AccountState = 'active' | 'blocked' | 'missing';

export interface BadgeCounts {
  notifications: number;
  friendRequests: number;
  /** Conversations with unread messages (same rule as GET /api/private/chat/unread-count). */
  chat: number;
}

/**
 * A chat message as the database holds it, before any per-viewer filtering: realtime derives
 * `hidden`, `reactedByMe` and the reply's visibility for each recipient from `blockedPairs`.
 */
export interface StoredMessage {
  id: string;
  conversationId: string;
  kind: MessageKind;
  senderId: string | null;
  sender: ChatSender | null;
  subjectId: string | null;
  subject: ChatSender | null;
  body: string | null;
  imagePathBase: string | null;
  systemCode: SystemMessageCode | null;
  data: Record<string, unknown>;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  reply: {
    id: string;
    senderId: string | null;
    sender: ChatSender | null;
    body: string | null;
    hasImage: boolean;
    deleted: boolean;
  } | null;
  /** One entry per (user, emoji), oldest first (at most 500). */
  reactions: { emoji: string; userId: string }[];
}

/** Everything one message event needs, read once and fanned out to every recipient. */
export interface MessageFanout {
  conversationKind: ConversationKind;
  /** false for the chat of a deactivated group: nobody gets anything. */
  conversationVisible: boolean;
  /** The message is the conversation's last one (its preview is in the list). */
  isLast: boolean;
  /** Active members (left_at IS NULL). */
  memberIds: string[];
  /** Blocks (either direction) involving the sender, the subject or the replied-to author. */
  blockedPairs: [string, string][];
  message: StoredMessage;
}

/**
 * Everything the realtime service reads from the database. Read-only: the backend owns every
 * write. Tests replace it with an in-memory fake.
 */
export interface RealtimeStore {
  /** profiles.is_active of the user (no profile yet = 'missing': not allowed to connect). */
  accountState(userId: string): Promise<AccountState>;
  /** Unread notifications + pending received friend requests, in one query. */
  badgeCounts(userId: string): Promise<BadgeCounts>;
  /** Friends (active, no block either way) — the people who may see this user's presence. */
  friendIds(userId: string): Promise<string[]>;
  /**
   * Whether the user may join `conversation:<id>`: an active member (left_at IS NULL) of a
   * visible conversation (group chats: the group is active; DMs: no block either way). The same
   * visibility as the backend's GET /conversations/:id.
   */
  canJoinConversation(userId: string, conversationId: string): Promise<boolean>;
  /** The message, its conversation's kind and active members, and the relevant blocks. */
  loadMessageFanout(conversationId: string, messageId: string): Promise<MessageFanout | null>;
}

/** Same rule as the backend's blockedEitherWaySql('$1', other). */
const notBlocked = (other: string) => `NOT EXISTS (SELECT 1 FROM blocked_users bu
      WHERE (bu.blocker_id = $1::uuid AND bu.blocked_id = ${other})
         OR (bu.blocker_id = ${other} AND bu.blocked_id = $1::uuid))`;

/**
 * Counting rules copied from the backend so the badges match its endpoints exactly:
 * - notifications: countUnreadNotifications (lib/notifications.ts)
 * - friendRequests: countReceivedRequests (lib/friends.ts)
 */
/**
 * Copy of the backend's CHAT_UNREAD_SQL (apps/backend/src/lib/chat.ts): a backend test compares
 * the two, so a change in one fails until the other follows.
 */
export const CHAT_UNREAD_SQL = `SELECT COUNT(*) FILTER (WHERE unread.n > 0)::int AS conversations,
       COALESCE(SUM(unread.n), 0)::int AS messages
  FROM conversation_members cm
  JOIN conversations c ON c.id = cm.conversation_id
  LEFT JOIN groups g ON g.id = c.group_id
  LEFT JOIN profiles p ON c.kind = 'dm' AND p.user_id = CASE WHEN c.dm_user_low = $1::uuid THEN c.dm_user_high ELSE c.dm_user_low END
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS n FROM (
      SELECT 1 FROM messages um
      WHERE um.conversation_id = c.id
        AND um.id > COALESCE(cm.last_read_message_id, 0)
        AND um.kind = 'user' AND um.deleted_at IS NULL
        AND um.sender_id IS DISTINCT FROM $1::uuid
        AND ${notBlocked('um.sender_id')}
      LIMIT 100) unread_rows
  ) unread ON true
 WHERE cm.user_id = $1
   AND cm.left_at IS NULL
  AND (c.kind <> 'group' OR g.is_active)
  AND (c.kind <> 'dm' OR ${notBlocked('p.user_id')})
   AND (cm.muted_until IS NULL OR cm.muted_until <= NOW())
   AND c.last_message_id > COALESCE(cm.last_read_message_id, 0)`;

export const BADGE_COUNTS_SQL = `SELECT
  (SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND NOT is_read) AS notifications,
  (SELECT COUNT(*)
     FROM friend_requests fr
     JOIN profiles p ON p.user_id = fr.requester_id AND p.is_active
    WHERE fr.addressee_id = $1
      AND fr.status = 'pending'
      AND ${notBlocked('p.user_id')}) AS friend_requests,
  (SELECT chat.conversations FROM (${CHAT_UNREAD_SQL}) chat) AS chat`;

/** Same visibility as the backend's getConversationAccess (chat.ts). */
export const CAN_JOIN_CONVERSATION_SQL = `SELECT 1
   FROM conversation_members cm
   JOIN conversations c ON c.id = cm.conversation_id
   LEFT JOIN groups g ON g.id = c.group_id
   LEFT JOIN profiles p ON c.kind = 'dm' AND p.user_id = CASE WHEN c.dm_user_low = $1::uuid THEN c.dm_user_high ELSE c.dm_user_low END
  WHERE cm.conversation_id = $2 AND cm.user_id = $1 AND cm.left_at IS NULL
    AND (c.kind <> 'group' OR g.is_active)
    AND (c.kind <> 'dm' OR ${notBlocked('p.user_id')})`;

/** Viewer-agnostic message row (the backend's messageColumnsSql without the viewer parts). */
export const MESSAGE_FANOUT_SQL = `SELECT msg.id::text AS id, msg.conversation_id, c.kind AS conversation_kind,
       (c.kind <> 'group' OR COALESCE(g.is_active, false)) AS conversation_visible,
       (c.last_message_id = msg.id) AS is_last,
       msg.kind, msg.sender_id, msg.body, msg.image_path_base, msg.system_code, msg.subject_id, msg.data,
       msg.edited_at, msg.deleted_at, msg.created_at,
       sp.name AS sender_name, sp.avatar_path_base AS sender_avatar, COALESCE(sp.is_active, false) AS sender_active,
       sj.name AS subject_name, sj.avatar_path_base AS subject_avatar, COALESCE(sj.is_active, false) AS subject_active,
       r.id::text AS reply_id, left(r.body, 140) AS reply_body, (r.image_path_base IS NOT NULL) AS reply_has_image,
       (r.deleted_at IS NOT NULL) AS reply_deleted, r.sender_id AS reply_sender_id, rp.name AS reply_sender_name,
       rp.avatar_path_base AS reply_sender_avatar, COALESCE(rp.is_active, false) AS reply_sender_active,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object('emoji', x.emoji, 'userId', x.user_id) ORDER BY x.created_at, x.emoji)
         FROM (SELECT emoji, user_id, created_at FROM message_reactions
               WHERE message_id = msg.id ORDER BY created_at LIMIT 500) x
       ), '[]'::jsonb) AS reactions,
       ARRAY(SELECT cm.user_id::text FROM conversation_members cm
              WHERE cm.conversation_id = msg.conversation_id AND cm.left_at IS NULL) AS member_ids
  FROM messages msg
  JOIN conversations c ON c.id = msg.conversation_id
  LEFT JOIN groups g ON g.id = c.group_id
  LEFT JOIN profiles sp ON sp.user_id = msg.sender_id
  LEFT JOIN profiles sj ON sj.user_id = msg.subject_id
  LEFT JOIN messages r ON r.id = msg.reply_to_id
  LEFT JOIN profiles rp ON rp.user_id = r.sender_id
 WHERE msg.id = $1::bigint AND msg.conversation_id = $2`;

export const BLOCK_PAIRS_SQL = `SELECT blocker_id, blocked_id FROM blocked_users
  WHERE blocker_id = ANY($1::uuid[]) OR blocked_id = ANY($1::uuid[])`;

interface FanoutRow {
  id: string;
  conversation_id: string;
  conversation_kind: ConversationKind;
  conversation_visible: boolean;
  is_last: boolean;
  kind: MessageKind;
  sender_id: string | null;
  body: string | null;
  image_path_base: string | null;
  system_code: SystemMessageCode | null;
  subject_id: string | null;
  data: Record<string, unknown> | null;
  edited_at: Date | null;
  deleted_at: Date | null;
  created_at: Date;
  sender_name: string | null;
  sender_avatar: string | null;
  sender_active: boolean;
  subject_name: string | null;
  subject_avatar: string | null;
  subject_active: boolean;
  reply_id: string | null;
  reply_body: string | null;
  reply_has_image: boolean | null;
  reply_deleted: boolean | null;
  reply_sender_id: string | null;
  reply_sender_name: string | null;
  reply_sender_avatar: string | null;
  reply_sender_active: boolean;
  reactions: { emoji: string; userId: string }[] | null;
  member_ids: string[] | null;
}

const iso = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

const person = (id: string | null, name: string | null, avatar: string | null, active: boolean): ChatSender | null =>
  id && active ? { userId: id, name: name ?? '', avatarPathBase: avatar } : null;

export function toStoredMessage(row: FanoutRow): StoredMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    kind: row.kind,
    senderId: row.sender_id,
    sender: person(row.sender_id, row.sender_name, row.sender_avatar, row.sender_active),
    subjectId: row.subject_id,
    subject: person(row.subject_id, row.subject_name, row.subject_avatar, row.subject_active),
    body: row.body,
    imagePathBase: row.image_path_base,
    systemCode: row.system_code,
    data: row.data ?? {},
    editedAt: iso(row.edited_at),
    deletedAt: iso(row.deleted_at),
    createdAt: iso(row.created_at) as string,
    reply: row.reply_id
      ? {
          id: row.reply_id,
          senderId: row.reply_sender_id,
          sender: person(row.reply_sender_id, row.reply_sender_name, row.reply_sender_avatar, row.reply_sender_active),
          body: row.reply_deleted ? null : row.reply_body,
          hasImage: !row.reply_deleted && !!row.reply_has_image,
          deleted: !!row.reply_deleted,
        }
      : null,
    reactions: row.reactions ?? [],
  };
}

export const FRIEND_IDS_SQL = `SELECT f.friend_id
   FROM friendships f
   JOIN profiles p ON p.user_id = f.friend_id AND p.is_active
  WHERE f.user_id = $1
    AND ${notBlocked('f.friend_id')}`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ID_RE = /^[1-9][0-9]{0,18}$/;

export function createPgStore(db: Queryable): RealtimeStore {
  return {
    async accountState(userId) {
      if (!UUID_RE.test(userId)) return 'missing';
      const result = await db.query<{ is_active: boolean }>(
        'SELECT is_active FROM profiles WHERE user_id = $1',
        [userId]
      );
      const row = result.rows[0];
      if (!row) return 'missing';
      return row.is_active ? 'active' : 'blocked';
    },
    async badgeCounts(userId) {
      const result = await db.query<{ notifications: string; friend_requests: string; chat: string | number | null }>(
        BADGE_COUNTS_SQL,
        [userId]
      );
      const row = result.rows[0];
      return {
        notifications: Number(row?.notifications ?? 0),
        friendRequests: Number(row?.friend_requests ?? 0),
        chat: Number(row?.chat ?? 0),
      };
    },
    async friendIds(userId) {
      const result = await db.query<{ friend_id: string }>(FRIEND_IDS_SQL, [userId]);
      return result.rows.map((row) => row.friend_id);
    },
    async canJoinConversation(userId, conversationId) {
      if (!UUID_RE.test(userId) || !UUID_RE.test(conversationId)) return false;
      const result = await db.query(CAN_JOIN_CONVERSATION_SQL, [userId, conversationId]);
      return result.rows.length > 0;
    },
    async loadMessageFanout(conversationId, messageId) {
      if (!UUID_RE.test(conversationId) || !MESSAGE_ID_RE.test(messageId)) return null;
      const result = await db.query<FanoutRow>(MESSAGE_FANOUT_SQL, [messageId, conversationId]);
      const row = result.rows[0];
      if (!row) return null;
      const people = [...new Set([row.sender_id, row.subject_id, row.reply_sender_id].filter((id): id is string => !!id))];
      const blocks = people.length
        ? (await db.query<{ blocker_id: string; blocked_id: string }>(BLOCK_PAIRS_SQL, [people])).rows
        : [];
      return {
        conversationKind: row.conversation_kind,
        conversationVisible: row.conversation_visible,
        isLast: row.is_last,
        memberIds: row.member_ids ?? [],
        blockedPairs: blocks.map((b): [string, string] => [b.blocker_id, b.blocked_id]),
        message: toStoredMessage(row),
      };
    },
  };
}
