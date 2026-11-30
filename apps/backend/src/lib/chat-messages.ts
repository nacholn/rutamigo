import {
  CHAT_RATE_LIMIT,
  EDIT_WINDOW_MINUTES,
  MESSAGE_PREVIEW_LENGTH,
  type ChatMessage,
  type ChatMessagePage,
  type ChatSender,
  type ConversationKind,
  type MessageKind,
  type NotificationType,
  type ReactionSummary,
  type SystemMessageCode,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { chatFailures, getConversationAccess, type ChatFailure, type ConversationAccess } from './chat';
import { messageEvent, publishDbEvents } from './chat-events';
import { notify } from './notifications';
import { iso } from './users';

/**
 * Chat messages: keyset pages, send (text or photo), edit, soft delete, reactions and the
 * notifications of a new message. See docs/features/FEATURE_CHAT.md.
 *
 * A message from someone blocked either way with the viewer (or a system message about them)
 * comes back `hidden: true` with no sender, body, image, reply or reactions — group and meetup
 * chats only, since a block hides the whole DM.
 */

// ── Reading ────────────────────────────────────────────────────────────────────────────

interface MessageRow {
  id: string;
  conversation_id: string;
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
  hidden: boolean;
  reply_id: string | null;
  reply_body: string | null;
  reply_has_image: boolean | null;
  reply_deleted: boolean | null;
  reply_sender_id: string | null;
  reply_sender_name: string | null;
  reply_sender_avatar: string | null;
  reply_sender_active: boolean;
  reply_hidden: boolean | null;
  reactions: ReactionSummary[] | null;
}

/** Message columns for viewer `$n` (`msg` + the joins of MESSAGE_FROM). */
export const messageColumnsSql = (viewer: string) => `msg.id::text AS id, msg.conversation_id, msg.kind, msg.sender_id,
       msg.body, msg.image_path_base, msg.system_code, msg.subject_id, msg.data, msg.edited_at, msg.deleted_at,
       msg.created_at,
       sp.name AS sender_name, sp.avatar_path_base AS sender_avatar, COALESCE(sp.is_active, false) AS sender_active,
       sj.name AS subject_name, sj.avatar_path_base AS subject_avatar, COALESCE(sj.is_active, false) AS subject_active,
       NOT (${blockedEitherWaySql(viewer, 'msg.sender_id')} AND ${blockedEitherWaySql(viewer, 'msg.subject_id')}) AS hidden,
       r.id::text AS reply_id, left(r.body, ${MESSAGE_PREVIEW_LENGTH}) AS reply_body,
       (r.image_path_base IS NOT NULL) AS reply_has_image, (r.deleted_at IS NOT NULL) AS reply_deleted,
       rp.user_id AS reply_sender_id, rp.name AS reply_sender_name, rp.avatar_path_base AS reply_sender_avatar,
       COALESCE(rp.is_active, false) AS reply_sender_active,
       NOT ${blockedEitherWaySql(viewer, 'r.sender_id')} AS reply_hidden,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'reactedByMe', x.mine) ORDER BY x.first_at, x.emoji)
         FROM (SELECT mr.emoji, COUNT(*)::int AS n, bool_or(mr.user_id = ${viewer}::uuid) AS mine, MIN(mr.created_at) AS first_at
               FROM message_reactions mr WHERE mr.message_id = msg.id GROUP BY mr.emoji) x
       ), '[]'::jsonb) AS reactions`;

export const MESSAGE_FROM = `FROM messages msg
  LEFT JOIN profiles sp ON sp.user_id = msg.sender_id
  LEFT JOIN profiles sj ON sj.user_id = msg.subject_id
  LEFT JOIN messages r ON r.id = msg.reply_to_id
  LEFT JOIN profiles rp ON rp.user_id = r.sender_id`;

const person = (id: string | null, name: string | null, avatar: string | null, active: boolean): ChatSender | null =>
  id && active ? { userId: id, name: name ?? '', avatarPathBase: avatar } : null;

export function toChatMessage(row: MessageRow): ChatMessage {
  const hidden = row.hidden;
  const deleted = row.deleted_at !== null;
  const replyHidden = !!row.reply_hidden;
  const replyDeleted = !!row.reply_deleted;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    kind: row.kind,
    sender: hidden ? null : person(row.sender_id, row.sender_name, row.sender_avatar, row.sender_active),
    subject: hidden ? null : person(row.subject_id, row.subject_name, row.subject_avatar, row.subject_active),
    body: hidden || deleted ? null : row.body,
    imagePathBase: hidden || deleted ? null : row.image_path_base,
    replyTo:
      row.reply_id && !hidden && !deleted
        ? {
            id: row.reply_id,
            sender: replyHidden
              ? null
              : person(row.reply_sender_id, row.reply_sender_name, row.reply_sender_avatar, row.reply_sender_active),
            body: replyHidden || replyDeleted ? null : row.reply_body,
            hasImage: !replyHidden && !replyDeleted && !!row.reply_has_image,
            deleted: replyDeleted,
            hidden: replyHidden,
          }
        : null,
    systemCode: row.system_code,
    data: hidden ? {} : (row.data ?? {}),
    reactions: hidden || deleted ? [] : (row.reactions ?? []),
    editedAt: iso(row.edited_at),
    deletedAt: iso(row.deleted_at),
    createdAt: iso(row.created_at) as string,
    hidden,
  };
}

async function fetchMessage(db: Queryable, viewer: string, messageId: string): Promise<ChatMessage | null> {
  const result = await db.query<MessageRow>(
    `/* chat:message */ SELECT ${messageColumnsSql('$1')}
  ${MESSAGE_FROM}
 WHERE msg.id = $2::bigint`,
    [viewer, messageId]
  );
  const row = result.rows[0];
  return row ? toChatMessage(row) : null;
}

export interface MessagePageOptions {
  limit: number;
  /** Older than this id (scroll up). */
  before: string | null;
  /** Newer than this id (catch-up after a reconnect). */
  after: string | null;
}

export type ListMessagesResult = ChatFailure | { ok: true; page: ChatMessagePage };

/**
 * GET …/messages: keyset on the id (stable under live inserts, unlike Bicicita's offset).
 * Initial / `before`: the newest `limit` older than `before`; `after`: the oldest `limit` newer
 * than `after`. Items always oldest → newest.
 */
export async function listMessages(
  viewer: string,
  conversationId: string,
  { limit, before, after }: MessagePageOptions
): Promise<ListMessagesResult> {
  const access = await getConversationAccess(viewer, conversationId);
  if (!access) return chatFailures.notFound();
  const params: unknown[] = [viewer, conversationId, limit + 1];
  let where = '';
  let order = 'DESC';
  if (after) {
    params.push(after);
    where = ' AND msg.id > $4::bigint';
    order = 'ASC';
  } else if (before) {
    params.push(before);
    where = ' AND msg.id < $4::bigint';
  }
  const result = await query<MessageRow>(
    `/* chat:messages */ SELECT ${messageColumnsSql('$1')}
  ${MESSAGE_FROM}
 WHERE msg.conversation_id = $2${where}
 ORDER BY msg.id ${order}
 LIMIT $3`,
    params
  );
  const hasMore = result.rows.length > limit;
  const rows = result.rows.slice(0, limit);
  if (order === 'DESC') rows.reverse();
  return { ok: true, page: { items: rows.map(toChatMessage), hasMore } };
}

// ── Sending ────────────────────────────────────────────────────────────────────────────

/**
 * Seconds until the viewer may send again, or 0. Counted in the database (works with several
 * backend instances): at most CHAT_RATE_LIMIT.messages per windowSeconds, all conversations.
 */
export async function rateLimitRetryAfter(viewer: string, db: Queryable = { query }): Promise<number> {
  const result = await db.query<{ n: number; retry_after: number | null }>(
    `/* chat:rate-limit */ SELECT COUNT(*)::int AS n,
            GREATEST(1, CEIL(EXTRACT(EPOCH FROM (MIN(created_at) + make_interval(secs => $2) - NOW()))))::int AS retry_after
       FROM (SELECT created_at FROM messages
              WHERE sender_id = $1 AND created_at > NOW() - make_interval(secs => $2)
              ORDER BY created_at DESC LIMIT $3) recent`,
    [viewer, CHAT_RATE_LIMIT.windowSeconds, CHAT_RATE_LIMIT.messages]
  );
  const row = result.rows[0];
  return row && Number(row.n) >= CHAT_RATE_LIMIT.messages ? Number(row.retry_after ?? 1) : 0;
}

export interface NewMessageInput {
  body: string | null;
  imagePathBase?: string | null;
  replyToId?: string | null;
}

export interface ChatNotice {
  type: NotificationType;
  recipients: string[];
  actorId: string;
  conversationId: string;
  data: Record<string, unknown>;
}

export type PostMessageResult = ChatFailure | { ok: true; message: ChatMessage; notice: ChatNotice };

const NOTIFICATION_TYPE: Record<ConversationKind, NotificationType> = {
  dm: 'message',
  group: 'group_message',
  meetup: 'meetup_message',
};

/** `data` of the message notifications (the web renders the text from it). */
export function chatNotificationData(access: ConversationAccess): Record<string, unknown> {
  switch (access.kind) {
    case 'dm':
      return { conversationId: access.id };
    case 'group':
      return { conversationId: access.id, groupId: access.groupId, groupSlug: access.groupSlug, groupName: access.groupName };
    case 'meetup':
      return {
        conversationId: access.id,
        meetupId: access.meetupId,
        meetupSlug: access.meetupSlug,
        title: access.meetupTitle,
        startsAt: access.meetupStartsAt,
      };
  }
}

export const chatUrl = (conversationId: string) => `/private/chat/${conversationId}`;

/** Checks that run before a photo is processed (cheap; repeated inside the transaction). */
export async function precheckPost(viewer: string, conversationId: string): Promise<ChatFailure | null> {
  const access = await getConversationAccess(viewer, conversationId);
  if (!access) return chatFailures.notFound();
  if (!access.permissions.canWrite) return chatFailures.readOnly(access.permissions.reason ?? 'read_only');
  const retryAfter = await rateLimitRetryAfter(viewer);
  return retryAfter > 0 ? chatFailures.rateLimited(retryAfter) : null;
}

/**
 * Sends a message. In ONE transaction, with the conversation row locked (ids in commit order):
 * access + canWrite, rate limit, the reply must be a visible, undeleted message of the SAME
 * conversation (400 replyToId not_found — the FK enforces it too), insert, bump the
 * conversation, move my watermark, publish `message new`. Returns who to notify after the
 * commit: active members except me and the muted ones.
 */
export async function postMessage(viewer: string, conversationId: string, input: NewMessageInput): Promise<PostMessageResult> {
  return withTransaction(async (client) => {
    const access = await getConversationAccess(viewer, conversationId, client, { forUpdate: true });
    if (!access) return chatFailures.notFound();
    if (!access.permissions.canWrite) return chatFailures.readOnly(access.permissions.reason ?? 'read_only');
    const retryAfter = await rateLimitRetryAfter(viewer, client);
    if (retryAfter > 0) return chatFailures.rateLimited(retryAfter);

    const replyToId = input.replyToId ?? null;
    if (replyToId) {
      const reply = await client.query(
        `/* chat:reply-target */ SELECT 1 FROM messages r
          WHERE r.id = $1::bigint AND r.conversation_id = $2 AND r.kind = 'user' AND r.deleted_at IS NULL
            AND ${blockedEitherWaySql('$3', 'r.sender_id')}`,
        [replyToId, conversationId, viewer]
      );
      if (reply.rows.length === 0) return chatFailures.field('replyToId', 'not_found');
    }

    const inserted = await client.query<{ id: string; created_at: Date }>(
      `/* chat:insert */ INSERT INTO messages (conversation_id, sender_id, kind, body, image_path_base, reply_to_id)
       VALUES ($1, $2, 'user', $3, $4, $5::bigint)
       RETURNING id::text AS id, created_at`,
      [conversationId, viewer, input.body || null, input.imagePathBase ?? null, replyToId]
    );
    const { id, created_at: createdAt } = inserted.rows[0];
    await client.query(
      '/* chat:bump */ UPDATE conversations SET last_message_id = $2::bigint, last_message_at = $3 WHERE id = $1',
      [conversationId, id, createdAt]
    );
    await client.query(
      `/* chat:own-watermark */ UPDATE conversation_members
          SET last_read_message_id = GREATEST(COALESCE(last_read_message_id, 0), $3::bigint), last_read_at = NOW()
        WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, viewer, id]
    );
    await publishDbEvents(client, [messageEvent(conversationId, id, 'new')]);

    const recipients = await client.query<{ user_id: string }>(
      `/* chat:recipients */ SELECT cm.user_id FROM conversation_members cm
        WHERE cm.conversation_id = $1 AND cm.left_at IS NULL AND cm.user_id <> $2
          AND (cm.muted_until IS NULL OR cm.muted_until <= NOW())
          AND COALESCE(cm.last_read_message_id, 0) < $3::bigint`,
      [conversationId, viewer, id]
    );
    const message = await fetchMessage(client, viewer, id);
    if (!message) throw new Error('The new message could not be read back');
    return {
      ok: true,
      message,
      notice: {
        type: NOTIFICATION_TYPE[access.kind],
        recipients: recipients.rows.map((r) => r.user_id),
        actorId: viewer,
        conversationId,
        data: chatNotificationData(access),
      },
    };
  });
}

/**
 * ONE notify() for all the recipients (Bicicita looped one by one). The three message types
 * collapse per conversation (relatedType 'conversation'): an unread notification is updated
 * with data.count + 1 instead of adding rows. Never deleted per message. Best effort.
 */
export async function notifyNewMessage(notice: ChatNotice): Promise<void> {
  if (notice.recipients.length === 0) return;
  await notify({
    userIds: notice.recipients,
    type: notice.type,
    actorId: notice.actorId,
    relatedType: 'conversation',
    relatedId: notice.conversationId,
    actionUrl: chatUrl(notice.conversationId),
    data: notice.data,
  });
}

// ── Edit / delete ──────────────────────────────────────────────────────────────────────

interface TargetRow {
  sender_id: string | null;
  kind: MessageKind;
  deleted_at: Date | null;
  created_at: Date;
  image_path_base: string | null;
  hidden: boolean;
}

async function loadTarget(db: Queryable, viewer: string, conversationId: string, messageId: string): Promise<TargetRow | null> {
  const result = await db.query<TargetRow>(
    `/* chat:target */ SELECT msg.sender_id, msg.kind, msg.deleted_at, msg.created_at, msg.image_path_base,
            NOT (${blockedEitherWaySql('$3', 'msg.sender_id')} AND ${blockedEitherWaySql('$3', 'msg.subject_id')}) AS hidden
       FROM messages msg WHERE msg.id = $1::bigint AND msg.conversation_id = $2
       FOR UPDATE OF msg`,
    [messageId, conversationId, viewer]
  );
  return result.rows[0] ?? null;
}

export type MessageResult = ChatFailure | { ok: true; message: ChatMessage };

/**
 * PATCH …/messages/:messageId { body }: my own user message, not deleted, within
 * EDIT_WINDOW_MINUTES (409 edit_window_closed), while I can still write.
 */
export async function editMessage(
  viewer: string,
  conversationId: string,
  messageId: string,
  body: string,
  now: Date = new Date()
): Promise<MessageResult> {
  return withTransaction(async (client) => {
    const access = await getConversationAccess(viewer, conversationId, client);
    if (!access) return chatFailures.notFound();
    const target = await loadTarget(client, viewer, conversationId, messageId);
    if (!target || target.hidden) return chatFailures.messageNotFound();
    if (target.kind !== 'user' || target.sender_id !== viewer) return chatFailures.forbidden('not_message_author');
    if (target.deleted_at) return chatFailures.conflict('message_deleted');
    if (!access.permissions.canWrite) return chatFailures.readOnly(access.permissions.reason ?? 'read_only');
    if (now.getTime() - new Date(target.created_at).getTime() > EDIT_WINDOW_MINUTES * 60_000) {
      return chatFailures.conflict('edit_window_closed', { minutes: EDIT_WINDOW_MINUTES });
    }
    await client.query(
      '/* chat:edit */ UPDATE messages SET body = $2, edited_at = NOW() WHERE id = $1::bigint',
      [messageId, body]
    );
    await publishDbEvents(client, [messageEvent(conversationId, messageId, 'edited')]);
    const message = await fetchMessage(client, viewer, messageId);
    if (!message) return chatFailures.messageNotFound();
    return { ok: true, message };
  });
}

export type DeleteMessageResult = ChatFailure | { ok: true; changed: boolean; imagePathBase: string | null };

/**
 * DELETE …/messages/:messageId: soft delete (body and image cleared, reactions removed) by its
 * author, or by a moderator in group / meetup chats (owner / admin; meetup organiser). System
 * messages are not deletable. Idempotent. The caller deletes the photo files after the commit.
 */
export async function deleteMessage(viewer: string, conversationId: string, messageId: string): Promise<DeleteMessageResult> {
  return withTransaction(async (client) => {
    const access = await getConversationAccess(viewer, conversationId, client);
    if (!access) return chatFailures.notFound();
    const target = await loadTarget(client, viewer, conversationId, messageId);
    if (!target) return chatFailures.messageNotFound();
    const own = target.sender_id === viewer;
    if (target.kind !== 'user' || (!own && !(access.kind !== 'dm' && access.permissions.canModerate))) {
      return target.hidden ? chatFailures.messageNotFound() : chatFailures.forbidden('not_allowed');
    }
    if (target.deleted_at) return { ok: true, changed: false, imagePathBase: null };
    await client.query(
      `/* chat:delete */ UPDATE messages
          SET body = NULL, image_path_base = NULL, deleted_at = NOW(), deleted_by = $2
        WHERE id = $1::bigint`,
      [messageId, viewer]
    );
    await client.query('/* chat:delete-reactions */ DELETE FROM message_reactions WHERE message_id = $1::bigint', [
      messageId,
    ]);
    await publishDbEvents(client, [messageEvent(conversationId, messageId, 'deleted')]);
    return { ok: true, changed: true, imagePathBase: target.image_path_base };
  });
}

// ── Reactions ──────────────────────────────────────────────────────────────────────────

export type ReactionResult = ChatFailure | { ok: true; reactions: ReactionSummary[] };

async function reactionSummary(db: Queryable, viewer: string, messageId: string): Promise<ReactionSummary[]> {
  const result = await db.query<{ emoji: string; count: number; mine: boolean }>(
    `/* chat:reactions */ SELECT emoji, COUNT(*)::int AS count, bool_or(user_id = $2::uuid) AS mine
       FROM message_reactions WHERE message_id = $1::bigint
      GROUP BY emoji ORDER BY MIN(created_at), emoji`,
    [messageId, viewer]
  );
  return result.rows.map((r) => ({ emoji: r.emoji, count: Number(r.count), reactedByMe: r.mine }));
}

/**
 * PUT (add) / DELETE (remove) my reaction `emoji` (already checked against REACTION_EMOJIS).
 * Only on visible, undeleted user messages. Adding needs write permission; removing does not.
 * Idempotent; an actual change publishes `message reaction`.
 */
export async function setReaction(
  viewer: string,
  conversationId: string,
  messageId: string,
  emoji: string,
  add: boolean
): Promise<ReactionResult> {
  return withTransaction(async (client) => {
    const access = await getConversationAccess(viewer, conversationId, client);
    if (!access) return chatFailures.notFound();
    const target = await loadTarget(client, viewer, conversationId, messageId);
    if (!target || target.hidden || target.kind !== 'user' || target.deleted_at) return chatFailures.messageNotFound();
    if (add && !access.permissions.canWrite) return chatFailures.readOnly(access.permissions.reason ?? 'read_only');

    const changed = add
      ? await client.query(
          `/* chat:react */ INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1::bigint, $2, $3)
           ON CONFLICT (message_id, user_id, emoji) DO NOTHING`,
          [messageId, viewer, emoji]
        )
      : await client.query(
          '/* chat:unreact */ DELETE FROM message_reactions WHERE message_id = $1::bigint AND user_id = $2 AND emoji = $3',
          [messageId, viewer, emoji]
        );
    if ((changed.rowCount ?? 0) > 0) {
      await publishDbEvents(client, [
        messageEvent(conversationId, messageId, 'reaction', { actorId: viewer, emoji, added: add }),
      ]);
    }
    return { ok: true, reactions: await reactionSummary(client, viewer, messageId) };
  });
}
