import {
  CHAT_UNREAD_CAP,
  MESSAGE_PREVIEW_LENGTH,
  isGroupManager,
  type ChatMessagePreview,
  type ChatReadResult,
  type ChatUnreadCount,
  type ConversationDetail,
  type ConversationKind,
  type ConversationMuteResult,
  type ConversationPermissions,
  type ConversationSummary,
  type CursorPage,
  type GroupRole,
  type MeetupStatus,
  type SportSlug,
  type SystemMessageCode,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { areFriends } from './friends';
import { cursorTimestampSql, toCursorPage, type Cursor } from './pagination';
import { getProfileStates, iso, toUserSummary, USER_SUMMARY_COLUMNS, USER_SUMMARY_JOIN, type UserSummaryRow } from './users';

/**
 * Chat: conversations, access and permissions, the conversation list, unread counts, read
 * watermarks and mute. Messages live in chat-messages.ts, membership sync in chat-membership.ts.
 * See docs/features/FEATURE_CHAT.md.
 *
 * Visibility (404 `conversation_not_found` otherwise, never 403):
 * - an ACTIVE member row (left_at IS NULL);
 * - group chats: the group is active;
 * - DMs: no block either way with the other person (a block hides the DM for both).
 *
 * Writing (`permissions.canWrite`): DMs need the two to be friends and the other account
 * active (else read-only `not_friends` / `user_not_available`); meetup chats are read-only while
 * the meetup is cancelled (`meetup_cancelled`); group chats always.
 */

// ── Failures ───────────────────────────────────────────────────────────────────────────

export interface ChatFailure {
  ok: false;
  status: number;
  error: string;
  details: Record<string, unknown>;
}

const failure = (status: number, error: string, details: Record<string, unknown>): ChatFailure => ({
  ok: false,
  status,
  error,
  details,
});

export const chatFailures = {
  notFound: () => failure(404, 'Conversation not found', { reason: 'conversation_not_found' }),
  messageNotFound: () => failure(404, 'Message not found', { reason: 'message_not_found' }),
  userNotAvailable: () => failure(404, 'User not available', { reason: 'user_not_available' }),
  readOnly: (reason: string) => failure(403, 'This conversation is read-only', { reason }),
  forbidden: (reason: string) => failure(403, 'Not allowed', { reason }),
  conflict: (reason: string, extra: Record<string, unknown> = {}) =>
    failure(409, 'Not allowed in the current state', { reason, ...extra }),
  field: (field: string, code: string) => failure(400, 'Invalid chat data', { field, code }),
  rateLimited: (retryAfter: number) =>
    failure(429, 'Too many messages, slow down', { reason: 'rate_limited', retryAfter }),
};

// ── Shared SQL ─────────────────────────────────────────────────────────────────────────

/** The other person of a DM for viewer `$n` (`c` = conversations). */
const otherDmUser = (viewer: string) =>
  `CASE WHEN c.dm_user_low = ${viewer}::uuid THEN c.dm_user_high ELSE c.dm_user_low END`;

/**
 * Unread messages of conversation `c` for member `cm` (viewer `$1`): user messages after the
 * watermark, from someone else, not deleted, whose sender is not blocked either way. Capped at
 * CHAT_UNREAD_CAP so a huge backlog costs at most that many index entries.
 */
export const unreadLateralSql = (viewer = '$1') => `LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS n FROM (
      SELECT 1 FROM messages um
      WHERE um.conversation_id = c.id
        AND um.id > COALESCE(cm.last_read_message_id, 0)
        AND um.kind = 'user' AND um.deleted_at IS NULL
        AND um.sender_id IS DISTINCT FROM ${viewer}::uuid
        AND ${blockedEitherWaySql(viewer, 'um.sender_id')}
      LIMIT ${CHAT_UNREAD_CAP}) unread_rows
  ) unread ON true`;

/** Visibility of `c` for member `cm`; needs `g` (group of a group chat) and `p` (other DM user). */
const visibleSql = (viewer = '$1') => `cm.left_at IS NULL
  AND (c.kind <> 'group' OR g.is_active)
  AND (c.kind <> 'dm' OR ${blockedEitherWaySql(viewer, 'p.user_id')})`;

/**
 * GET /chat/unread-count and the realtime `badge:update { chat }` (apps/realtime/src/store.ts
 * keeps an identical copy; a test compares them): conversations with unread messages and their
 * total, muted conversations excluded.
 */
export const CHAT_UNREAD_SQL = `SELECT COUNT(*) FILTER (WHERE unread.n > 0)::int AS conversations,
       COALESCE(SUM(unread.n), 0)::int AS messages
  FROM conversation_members cm
  JOIN conversations c ON c.id = cm.conversation_id
  LEFT JOIN groups g ON g.id = c.group_id
  LEFT JOIN profiles p ON c.kind = 'dm' AND p.user_id = ${otherDmUser('$1')}
  ${unreadLateralSql('$1')}
 WHERE cm.user_id = $1
   AND ${visibleSql('$1')}
   AND (cm.muted_until IS NULL OR cm.muted_until <= NOW())
   AND c.last_message_id > COALESCE(cm.last_read_message_id, 0)`;

export async function getChatUnreadCount(viewer: string, db: Queryable = { query }): Promise<ChatUnreadCount> {
  const result = await db.query<{ conversations: number; messages: number }>(`/* chat:unread */ ${CHAT_UNREAD_SQL}`, [
    viewer,
  ]);
  const row = result.rows[0];
  return { conversations: Number(row?.conversations ?? 0), messages: Number(row?.messages ?? 0) };
}

// ── Access ─────────────────────────────────────────────────────────────────────────────

export interface ConversationAccess {
  id: string;
  kind: ConversationKind;
  groupId: string | null;
  groupSlug: string | null;
  groupName: string | null;
  meetupId: string | null;
  meetupSlug: string | null;
  meetupTitle: string | null;
  meetupStartsAt: string | null;
  lastMessageId: string | null;
  lastReadMessageId: string | null;
  otherUserId: string | null;
  permissions: ConversationPermissions;
}

interface AccessRow {
  id: string;
  kind: ConversationKind;
  group_id: string | null;
  group_active: boolean | null;
  group_slug: string | null;
  group_name: string | null;
  meetup_id: string | null;
  meetup_slug: string | null;
  meetup_title: string | null;
  meetup_starts_at: Date | null;
  meetup_status: MeetupStatus | null;
  meetup_created_by: string | null;
  my_group_role: GroupRole | null;
  last_message_id: string | null;
  last_read_message_id: string | null;
  other_id: string | null;
  other_active: boolean | null;
  is_friend: boolean;
  other_blocked: boolean;
}

/** Permissions of a member, from the columns both the access and the summary queries select. */
export function permissionsOf(
  viewer: string,
  row: Pick<AccessRow, 'kind' | 'other_active' | 'is_friend' | 'meetup_status' | 'meetup_created_by' | 'my_group_role'>
): ConversationPermissions {
  const manager = isGroupManager(row.my_group_role);
  switch (row.kind) {
    case 'dm': {
      if (!row.other_active) return { canWrite: false, reason: 'user_not_available', canModerate: false };
      if (!row.is_friend) return { canWrite: false, reason: 'not_friends', canModerate: false };
      return { canWrite: true, reason: null, canModerate: false };
    }
    case 'group':
      return { canWrite: true, reason: null, canModerate: manager };
    case 'meetup': {
      const canModerate = manager || row.meetup_created_by === viewer;
      return row.meetup_status === 'cancelled'
        ? { canWrite: false, reason: 'meetup_cancelled', canModerate }
        : { canWrite: true, reason: null, canModerate };
    }
  }
}

const accessSql = (forUpdate: boolean) => `/* chat:access */ SELECT c.id, c.kind,
       c.last_message_id::text AS last_message_id, cm.last_read_message_id::text AS last_read_message_id,
       c.group_id, g.is_active AS group_active, g.slug AS group_slug, g.name AS group_name,
       c.meetup_id, mt.slug AS meetup_slug, mt.title AS meetup_title, mt.starts_at AS meetup_starts_at,
       mt.status AS meetup_status, mt.created_by AS meetup_created_by,
       (SELECT gm.role FROM group_members gm
         WHERE gm.group_id = COALESCE(c.group_id, mt.group_id) AND gm.user_id = $2 AND gm.status = 'active') AS my_group_role,
       p.user_id AS other_id, p.is_active AS other_active,
       EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $2 AND f.friend_id = p.user_id) AS is_friend,
       (p.user_id IS NOT NULL AND NOT ${blockedEitherWaySql('$2', 'p.user_id')}) AS other_blocked
  FROM conversations c
  JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2 AND cm.left_at IS NULL
  LEFT JOIN groups g ON g.id = c.group_id
  LEFT JOIN meetups mt ON mt.id = c.meetup_id
  LEFT JOIN profiles p ON c.kind = 'dm' AND p.user_id = ${otherDmUser('$2')}
 WHERE c.id = $1${forUpdate ? '\n FOR UPDATE OF c' : ''}`;

/**
 * The viewer's access to a conversation, or null when it does not exist for them. With
 * `forUpdate` (posting) the conversation row is locked until the commit, so message ids of one
 * conversation are allocated and committed in order: keyset and watermarks never skip a row.
 */
export async function getConversationAccess(
  viewer: string,
  conversationId: string,
  db: Queryable = { query },
  { forUpdate = false }: { forUpdate?: boolean } = {}
): Promise<ConversationAccess | null> {
  const result = await db.query<AccessRow>(accessSql(forUpdate), [conversationId, viewer]);
  const row = result.rows[0];
  if (!row) return null;
  if (row.kind === 'group' && !row.group_active) return null;
  if (row.other_blocked) return null;
  return {
    id: row.id,
    kind: row.kind,
    groupId: row.group_id,
    groupSlug: row.group_slug,
    groupName: row.group_name,
    meetupId: row.meetup_id,
    meetupSlug: row.meetup_slug,
    meetupTitle: row.meetup_title,
    meetupStartsAt: iso(row.meetup_starts_at),
    lastMessageId: row.last_message_id,
    lastReadMessageId: row.last_read_message_id,
    otherUserId: row.other_id,
    permissions: permissionsOf(viewer, row),
  };
}

// ── Summaries (list and detail) ────────────────────────────────────────────────────────

interface SummaryRow extends UserSummaryRow {
  id: string;
  kind: ConversationKind;
  activity_at: Date;
  activity_k: string;
  joined_at: Date;
  last_read_message_id: string | null;
  last_read_at: Date | null;
  muted_until: Date | null;
  is_muted: boolean;
  other_active: boolean | null;
  is_friend: boolean;
  group_id: string | null;
  group_slug: string | null;
  group_name: string | null;
  group_image: string | null;
  group_member_count: number | null;
  meetup_id: string | null;
  meetup_slug: string | null;
  meetup_title: string | null;
  meetup_sport: SportSlug | null;
  meetup_starts_at: Date | null;
  meetup_timezone: string | null;
  meetup_status: MeetupStatus | null;
  meetup_image: string | null;
  meetup_created_by: string | null;
  meetup_group_id: string | null;
  meetup_group_slug: string | null;
  meetup_group_name: string | null;
  my_group_role: GroupRole | null;
  lm_id: string | null;
  lm_kind: 'user' | 'system' | null;
  lm_sender_id: string | null;
  lm_sender_name: string | null;
  lm_sender_active: boolean | null;
  lm_body: string | null;
  lm_has_image: boolean | null;
  lm_system_code: SystemMessageCode | null;
  lm_subject_name: string | null;
  lm_deleted: boolean | null;
  lm_hidden: boolean | null;
  lm_created_at: Date | null;
  unread_count: number | null;
}

/**
 * ONE statement for the whole list (Bicicita ran two queries per friend and per group): the
 * other DM user, the group / meetup, the last message (LEFT JOIN on last_message_id) and the
 * unread count (LATERAL over the (conversation_id, id) index from the watermark).
 */
const SUMMARY_SQL = `SELECT c.id, c.kind,
       COALESCE(c.last_message_at, c.created_at) AS activity_at,
       ${cursorTimestampSql('COALESCE(c.last_message_at, c.created_at)')} AS activity_k,
       cm.joined_at, cm.last_read_message_id::text AS last_read_message_id, cm.last_read_at, cm.muted_until,
       (cm.muted_until IS NOT NULL AND cm.muted_until > NOW()) AS is_muted,
       ${USER_SUMMARY_COLUMNS},
       p.is_active AS other_active,
       EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $1 AND f.friend_id = p.user_id) AS is_friend,
       g.id AS group_id, g.slug AS group_slug, g.name AS group_name, g.main_image_path_base AS group_image,
       g.member_count AS group_member_count,
       mt.id AS meetup_id, mt.slug AS meetup_slug, mt.title AS meetup_title, mt.sport AS meetup_sport,
       mt.starts_at AS meetup_starts_at, mt.timezone AS meetup_timezone, mt.status AS meetup_status,
       mt.main_image_path_base AS meetup_image, mt.created_by AS meetup_created_by,
       mg.id AS meetup_group_id, mg.slug AS meetup_group_slug, mg.name AS meetup_group_name,
       (SELECT gm.role FROM group_members gm
         WHERE gm.group_id = COALESCE(c.group_id, mt.group_id) AND gm.user_id = $1 AND gm.status = 'active') AS my_group_role,
       lm.id::text AS lm_id, lm.kind AS lm_kind, lm.sender_id AS lm_sender_id, lp.name AS lm_sender_name,
       lp.is_active AS lm_sender_active, left(lm.body, ${MESSAGE_PREVIEW_LENGTH}) AS lm_body,
       (lm.image_path_base IS NOT NULL) AS lm_has_image, lm.system_code AS lm_system_code,
       ls.name AS lm_subject_name, (lm.deleted_at IS NOT NULL) AS lm_deleted, lm.created_at AS lm_created_at,
       NOT (${blockedEitherWaySql('$1', 'lm.sender_id')} AND ${blockedEitherWaySql('$1', 'lm.subject_id')}) AS lm_hidden,
       unread.n AS unread_count
  FROM conversation_members cm
  JOIN conversations c ON c.id = cm.conversation_id
  LEFT JOIN groups g ON g.id = c.group_id
  LEFT JOIN meetups mt ON mt.id = c.meetup_id
  LEFT JOIN groups mg ON mg.id = mt.group_id
  LEFT JOIN profiles p ON c.kind = 'dm' AND p.user_id = ${otherDmUser('$1')}
  ${USER_SUMMARY_JOIN}
  LEFT JOIN messages lm ON lm.id = c.last_message_id
  LEFT JOIN profiles lp ON lp.user_id = lm.sender_id
  LEFT JOIN profiles ls ON ls.user_id = lm.subject_id
  ${unreadLateralSql('$1')}
 WHERE cm.user_id = $1
   AND ${visibleSql('$1')}`;

function toPreview(row: SummaryRow): ChatMessagePreview | null {
  if (!row.lm_id || !row.lm_kind || !row.lm_created_at) return null;
  const hidden = !!row.lm_hidden;
  const deleted = !!row.lm_deleted;
  const showSender = !hidden && !!row.lm_sender_active;
  return {
    id: row.lm_id,
    kind: row.lm_kind,
    senderId: showSender ? row.lm_sender_id : null,
    senderName: showSender ? row.lm_sender_name : null,
    body: hidden || deleted ? null : row.lm_body,
    hasImage: !hidden && !deleted && !!row.lm_has_image,
    systemCode: row.lm_system_code,
    subjectName: hidden ? null : row.lm_subject_name,
    deleted,
    hidden,
    createdAt: iso(row.lm_created_at) as string,
  };
}

function toSummary(row: SummaryRow): ConversationSummary {
  return {
    id: row.id,
    kind: row.kind,
    otherUser: row.kind === 'dm' && row.user_id && row.other_active ? toUserSummary(row) : null,
    group:
      row.kind === 'group' && row.group_id
        ? {
            id: row.group_id,
            slug: row.group_slug ?? '',
            name: row.group_name ?? '',
            mainImagePathBase: row.group_image,
            memberCount: Number(row.group_member_count ?? 0),
          }
        : null,
    meetup:
      row.kind === 'meetup' && row.meetup_id
        ? {
            id: row.meetup_id,
            slug: row.meetup_slug ?? '',
            title: row.meetup_title ?? '',
            sport: row.meetup_sport as SportSlug,
            startsAt: iso(row.meetup_starts_at) as string,
            timezone: row.meetup_timezone ?? 'Europe/Madrid',
            status: row.meetup_status as MeetupStatus,
            mainImagePathBase: row.meetup_image,
            group: row.meetup_group_id
              ? { id: row.meetup_group_id, slug: row.meetup_group_slug ?? '', name: row.meetup_group_name ?? '' }
              : null,
          }
        : null,
    lastMessage: toPreview(row),
    activityAt: iso(row.activity_at) as string,
    unreadCount: Number(row.unread_count ?? 0),
    mutedUntil: iso(row.muted_until),
    isMuted: !!row.is_muted,
  };
}

export interface ListConversationsOptions {
  limit: number;
  cursor: Cursor | null;
  kind: ConversationKind | null;
}

/**
 * The viewer's conversations, most recent activity first (keyset on activity, id). Empty DMs
 * (opened but never written) are left out.
 */
export async function listConversations(
  viewer: string,
  { limit, cursor, kind }: ListConversationsOptions,
  db: Queryable = { query }
): Promise<CursorPage<ConversationSummary>> {
  const params: unknown[] = [viewer, limit + 1];
  const where = ["(c.kind <> 'dm' OR c.last_message_id IS NOT NULL)"];
  if (kind) {
    params.push(kind);
    where.push(`c.kind = $${params.length}`);
  }
  if (cursor) {
    params.push(cursor.k, cursor.id);
    where.push(
      `(COALESCE(c.last_message_at, c.created_at), c.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`
    );
  }
  const result = await db.query<SummaryRow>(
    `/* chat:list */ ${SUMMARY_SQL}
   AND ${where.join(' AND ')}
 ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC
 LIMIT $2`,
    params
  );
  return toCursorPage(result.rows, limit, toSummary, (row) => ({ k: row.activity_k, id: row.id }));
}

/** Detail + permissions + my membership, or null when the conversation does not exist for me. */
export async function getConversationDetail(
  viewer: string,
  conversationId: string,
  db: Queryable = { query }
): Promise<ConversationDetail | null> {
  const result = await db.query<SummaryRow>(`/* chat:detail */ ${SUMMARY_SQL}\n   AND c.id = $2`, [
    viewer,
    conversationId,
  ]);
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...toSummary(row),
    permissions: permissionsOf(viewer, row),
    membership: {
      joinedAt: iso(row.joined_at) as string,
      lastReadMessageId: row.last_read_message_id,
      lastReadAt: iso(row.last_read_at),
    },
  };
}

// ── Direct messages ────────────────────────────────────────────────────────────────────

export type OpenDmResult =
  | ChatFailure
  | { ok: true; created: boolean; conversation: ConversationDetail };

/** The ordered pair the conversations table stores (dm_user_low < dm_user_high). */
export const dmPair = (a: string, b: string): [string, string] => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? [x, y] : [y, x];
};

/**
 * POST /conversations/dm { userId }: opens (or creates) the DM with a friend. Self → 400;
 * missing, inactive or blocked either way → 404 user_not_available (a block is never revealed);
 * not friends → 403 not_friends. An existing DM between ex-friends stays readable from the list.
 */
export async function openDirectConversation(viewer: string, other: string): Promise<OpenDmResult> {
  if (viewer === other) return chatFailures.field('userId', 'self');
  const states = await getProfileStates([viewer, other]);
  if (!states.get(viewer)?.isActive) return chatFailures.forbidden('no_profile');
  if (!states.get(other)?.isActive) return chatFailures.userNotAvailable();
  const blocked = await query(
    `/* chat:dm-blocked */ SELECT 1 FROM blocked_users
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1`,
    [viewer, other]
  );
  if (blocked.rows.length > 0) return chatFailures.userNotAvailable();
  if (!(await areFriends(viewer, other))) return chatFailures.forbidden('not_friends');

  const [low, high] = dmPair(viewer, other);
  const { id, created } = await withTransaction(async (client) => {
    const inserted = await client.query<{ id: string }>(
      `/* chat:dm-create */ INSERT INTO conversations (kind, dm_user_low, dm_user_high) VALUES ('dm', $1, $2)
       ON CONFLICT (dm_user_low, dm_user_high) DO NOTHING RETURNING id`,
      [low, high]
    );
    let conversationId = inserted.rows[0]?.id ?? null;
    if (!conversationId) {
      const existing = await client.query<{ id: string }>(
        '/* chat:dm-find */ SELECT id FROM conversations WHERE dm_user_low = $1 AND dm_user_high = $2',
        [low, high]
      );
      conversationId = existing.rows[0]?.id ?? null;
    }
    if (!conversationId) throw new Error('DM conversation could not be created');
    await client.query(
      `/* chat:dm-members */ INSERT INTO conversation_members (conversation_id, user_id)
       SELECT $1, u FROM unnest($2::uuid[]) AS u
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET left_at = NULL
         WHERE conversation_members.left_at IS NOT NULL`,
      [conversationId, [low, high]]
    );
    return { id: conversationId, created: inserted.rows.length > 0 };
  });
  const conversation = await getConversationDetail(viewer, id);
  if (!conversation) return chatFailures.userNotAvailable();
  return { ok: true, created, conversation };
}

// ── Read watermark ─────────────────────────────────────────────────────────────────────

export type MarkReadResult = ChatFailure | ({ ok: true } & ChatReadResult);

/**
 * POST /conversations/:id/read { messageId }: moves my watermark forward to `messageId` (never
 * back: GREATEST). The message must belong to the conversation (400 messageId not_found).
 * Reaching the last message also marks this conversation's message notifications read.
 */
export async function markConversationRead(viewer: string, conversationId: string, messageId: string): Promise<MarkReadResult> {
  const access = await getConversationAccess(viewer, conversationId);
  if (!access) return chatFailures.notFound();
  const updated = await query<{ last_read_message_id: string; caught_up: boolean }>(
    `/* chat:read */ UPDATE conversation_members cm
        SET last_read_message_id = GREATEST(COALESCE(cm.last_read_message_id, 0), $3::bigint), last_read_at = NOW()
       FROM conversations c
      WHERE cm.conversation_id = $1 AND cm.user_id = $2 AND cm.left_at IS NULL AND c.id = cm.conversation_id
        AND EXISTS (SELECT 1 FROM messages WHERE id = $3::bigint AND conversation_id = $1)
     RETURNING cm.last_read_message_id::text AS last_read_message_id,
               (cm.last_read_message_id >= COALESCE(c.last_message_id, 0)) AS caught_up`,
    [conversationId, viewer, messageId]
  );
  const row = updated.rows[0];
  if (!row) return chatFailures.field('messageId', 'not_found');
  if (row.caught_up) {
    await query(
      `/* chat:read-notifications */ UPDATE notifications SET is_read = true, read_at = NOW()
       WHERE user_id = $1 AND related_type = 'conversation' AND related_id = $2 AND NOT is_read`,
      [viewer, conversationId]
    );
  }
  const detail = await getConversationDetail(viewer, conversationId);
  return {
    ok: true,
    conversationId,
    lastReadMessageId: row.last_read_message_id,
    unreadCount: detail?.unreadCount ?? 0,
    chat: await getChatUnreadCount(viewer),
  };
}

// ── Mute ───────────────────────────────────────────────────────────────────────────────

export type MuteResult = ChatFailure | ({ ok: true } & ConversationMuteResult);

/** PATCH /conversations/:id { mutedUntil }: future ISO instant or null (unmute). */
export async function setConversationMute(
  viewer: string,
  conversationId: string,
  mutedUntil: Date | null
): Promise<MuteResult> {
  const access = await getConversationAccess(viewer, conversationId);
  if (!access) return chatFailures.notFound();
  const result = await query<{ muted_until: Date | null; is_muted: boolean }>(
    `/* chat:mute */ UPDATE conversation_members SET muted_until = $3::timestamptz
      WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
     RETURNING muted_until, (muted_until IS NOT NULL AND muted_until > NOW()) AS is_muted`,
    [conversationId, viewer, mutedUntil ? mutedUntil.toISOString() : null]
  );
  const row = result.rows[0];
  if (!row) return chatFailures.notFound();
  return { ok: true, conversationId, mutedUntil: iso(row.muted_until), isMuted: row.is_muted };
}
