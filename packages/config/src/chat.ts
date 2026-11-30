/**
 * Chat (Block 9): one unified model for direct messages between friends, group chats and
 * meetup chats. Shared by the backend (validation, limits, API shapes), apps/realtime (event
 * payloads) and the web. See docs/features/FEATURE_CHAT.md.
 *
 * Message ids are Postgres `bigserial`: they travel as decimal strings (a JS number loses
 * precision above 2^53) and are monotonic per conversation, so they serve as the keyset cursor
 * (`before` / `after`) and as the read watermark.
 */
import type { MeetupStatus } from './meetups';
import type { SportSlug } from './sports';
import type { UserSummary } from './types';

// ── Kinds and codes ─────────────────────────────────────────────────────────────────────

/** `dm` = two friends; `group` = one per group (active members); `meetup` = one per meetup. */
export const CONVERSATION_KINDS = ['dm', 'group', 'meetup'] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

export const MESSAGE_KINDS = ['user', 'system'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/**
 * System messages (no sender). `member_joined` / `member_left` only in group chats (meetup
 * chats would be too noisy); `meetup_cancelled` / `meetup_reactivated` in meetup chats.
 */
export const SYSTEM_MESSAGE_CODES = ['member_joined', 'member_left', 'meetup_cancelled', 'meetup_reactivated'] as const;
export type SystemMessageCode = (typeof SYSTEM_MESSAGE_CODES)[number];

/** Why a member can read but not write. Never reveals a block (a block hides the DM instead). */
export const CONVERSATION_READ_ONLY_REASONS = ['not_friends', 'user_not_available', 'meetup_cancelled'] as const;
export type ConversationReadOnlyReason = (typeof CONVERSATION_READ_ONLY_REASONS)[number];

// ── Limits ──────────────────────────────────────────────────────────────────────────────

/** Characters (code points, like Postgres char_length) of a message body. */
export const MESSAGE_MAX_LENGTH = 2000;
/** Characters of the last-message preview in the conversation list and reply quotes. */
export const MESSAGE_PREVIEW_LENGTH = 140;
/** Own messages can be edited for this long after sending. */
export const EDIT_WINDOW_MINUTES = 15;
/** Per user, across all conversations: more → 429 `rate_limited` with `retryAfter` seconds. */
export const CHAT_RATE_LIMIT = { messages: 20, windowSeconds: 10 } as const;
export const CHAT_MESSAGES_DEFAULT_LIMIT = 30;
export const CHAT_MESSAGES_MAX_LIMIT = 50;
export const CONVERSATIONS_DEFAULT_LIMIT = 20;
export const CONVERSATIONS_MAX_LIMIT = 50;
/** Unread counts stop at this number per conversation (the UI shows "99+"). */
export const CHAT_UNREAD_CAP = 100;

/** The only reactions accepted (PUT …/reactions { emoji }). */
export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '👏', '💪'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export function isReactionEmoji(value: unknown): value is ReactionEmoji {
  return typeof value === 'string' && (REACTION_EMOJIS as readonly string[]).includes(value);
}

export function isConversationKind(value: unknown): value is ConversationKind {
  return typeof value === 'string' && (CONVERSATION_KINDS as readonly string[]).includes(value);
}

// ── Validation ──────────────────────────────────────────────────────────────────────────

export type MessageBodyResult =
  | { ok: true; value: string }
  | { ok: false; field: 'body'; code: 'required' | 'too_long' | 'invalid' };

// Control characters except tab and newline (\u0000-\u0008, \u000B-\u001F, \u007F).
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/** Length in code points (what Postgres' char_length and the CHECK count). */
export const codePointLength = (text: string): number => Array.from(text).length;

/**
 * A message body: string, CRLF → LF, control characters removed, trimmed, 1..MESSAGE_MAX_LENGTH
 * code points. `allowEmpty` (image messages: the caption is optional) turns '' into ok ''.
 */
export function parseMessageBody(value: unknown, { allowEmpty = false }: { allowEmpty?: boolean } = {}): MessageBodyResult {
  if (value === undefined || value === null) {
    return allowEmpty ? { ok: true, value: '' } : { ok: false, field: 'body', code: 'required' };
  }
  if (typeof value !== 'string') return { ok: false, field: 'body', code: 'invalid' };
  const text = value.replace(/\r\n?/g, '\n').replace(CONTROL_RE, '').trim();
  if (!text) return allowEmpty ? { ok: true, value: '' } : { ok: false, field: 'body', code: 'required' };
  if (codePointLength(text) > MESSAGE_MAX_LENGTH) return { ok: false, field: 'body', code: 'too_long' };
  return { ok: true, value: text };
}

const MESSAGE_ID_RE = /^[1-9][0-9]{0,18}$/;
const MAX_BIGINT = 9223372036854775807n;

/** A message id (positive bigint as a decimal string or a safe integer) → canonical string, or null. */
export function parseMessageId(value: unknown): string | null {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !MESSAGE_ID_RE.test(text)) return null;
  return BigInt(text) <= MAX_BIGINT ? text : null;
}

/** Larger of two message ids (strings), null-safe. */
export function maxMessageId(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return BigInt(a) >= BigInt(b) ? a : b;
}

// ── API shapes ──────────────────────────────────────────────────────────────────────────

/** The few fields of a person a message needs. */
export interface ChatSender {
  userId: string;
  name: string;
  avatarPathBase: string | null;
}

/** The message a reply quotes. `hidden`: its author is blocked either way with the viewer. */
export interface ChatReplyPreview {
  id: string;
  sender: ChatSender | null;
  /** Up to MESSAGE_PREVIEW_LENGTH characters; null when deleted, hidden or image-only. */
  body: string | null;
  hasImage: boolean;
  deleted: boolean;
  hidden: boolean;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

/**
 * One message. Viewer-specific fields: `hidden` (the sender or the subject of a system message
 * is blocked either way with the viewer: no body, image, reply or reactions) and
 * `reactions[].reactedByMe`. Edit / delete buttons: sender = me (edit only within
 * EDIT_WINDOW_MINUTES), or `permissions.canModerate` for deleting in group and meetup chats.
 */
export interface ChatMessage {
  /** bigint as a string. */
  id: string;
  conversationId: string;
  kind: MessageKind;
  /** null for system messages and for senders whose account is gone or inactive. */
  sender: ChatSender | null;
  /** Who a system message is about (member_joined / member_left). */
  subject: ChatSender | null;
  body: string | null;
  imagePathBase: string | null;
  replyTo: ChatReplyPreview | null;
  systemCode: SystemMessageCode | null;
  /** System message values (e.g. `reason` of meetup_cancelled). `{}` for user messages. */
  data: Record<string, unknown>;
  reactions: ReactionSummary[];
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  hidden: boolean;
}

/** Last message of a conversation in the list (and in `conversation:activity`). */
export interface ChatMessagePreview {
  id: string;
  kind: MessageKind;
  senderId: string | null;
  senderName: string | null;
  /** Up to MESSAGE_PREVIEW_LENGTH characters; null when deleted, hidden, image-only or system. */
  body: string | null;
  hasImage: boolean;
  systemCode: SystemMessageCode | null;
  /** subject of a system message (member_joined / member_left), for the text. */
  subjectName: string | null;
  deleted: boolean;
  hidden: boolean;
  createdAt: string;
}

export interface ConversationGroupRef {
  id: string;
  slug: string;
  name: string;
  mainImagePathBase: string | null;
  memberCount: number;
}

export interface ConversationMeetupRef {
  id: string;
  slug: string;
  title: string;
  sport: SportSlug;
  startsAt: string;
  timezone: string;
  status: MeetupStatus;
  mainImagePathBase: string | null;
  group: { id: string; slug: string; name: string } | null;
}

/** One row of GET /api/private/conversations. Exactly one of otherUser / group / meetup applies. */
export interface ConversationSummary {
  id: string;
  kind: ConversationKind;
  /** dm: the other person (null when their account is inactive). */
  otherUser: UserSummary | null;
  group: ConversationGroupRef | null;
  meetup: ConversationMeetupRef | null;
  lastMessage: ChatMessagePreview | null;
  /** last_message_at, or the creation time of an empty conversation (the list order). */
  activityAt: string;
  /** User messages after my watermark from others (not deleted, not hidden), capped at CHAT_UNREAD_CAP. */
  unreadCount: number;
  mutedUntil: string | null;
  isMuted: boolean;
}

export interface ConversationPermissions {
  canWrite: boolean;
  /** Set when canWrite is false. */
  reason: ConversationReadOnlyReason | null;
  /** May delete others' messages: owner / admin of the group; organiser or group managers of the meetup. */
  canModerate: boolean;
}

/** GET /api/private/conversations/:id, POST /api/private/conversations/dm. */
export interface ConversationDetail extends ConversationSummary {
  permissions: ConversationPermissions;
  membership: { joinedAt: string; lastReadMessageId: string | null; lastReadAt: string | null };
}

/** GET …/messages?before=|after=&limit= — always oldest → newest. */
export interface ChatMessagePage {
  items: ChatMessage[];
  /** before / initial: older messages exist; after: newer messages exist (fetch again). */
  hasMore: boolean;
}

/** GET /api/private/chat/unread-count (muted conversations excluded). */
export interface ChatUnreadCount {
  conversations: number;
  messages: number;
}

/** POST …/read { messageId } */
export interface ChatReadResult {
  conversationId: string;
  lastReadMessageId: string | null;
  unreadCount: number;
  chat: ChatUnreadCount;
}

/** PATCH /api/private/conversations/:id { mutedUntil } */
export interface ConversationMuteResult {
  conversationId: string;
  mutedUntil: string | null;
  isMuted: boolean;
}

/** DELETE …/messages/:messageId */
export interface ChatMessageDeleted {
  id: string;
  conversationId: string;
  deleted: true;
}

/** PUT | DELETE …/messages/:messageId/reactions { emoji } */
export interface ChatReactionResult {
  messageId: string;
  reactions: ReactionSummary[];
}
