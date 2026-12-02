import {
  CHAT_UNREAD_CAP,
  EDIT_WINDOW_MINUTES,
  type ChatMessage,
  type ChatMessagePreview,
  type ConversationActivityPayload,
  type ConversationDetail,
  type ConversationKind,
  type ConversationSummary,
  type MessageReactionPayload,
  type ReactionSummary,
} from '@rutamigo/config';
import { dayKeyOf } from './meetups';

/**
 * Chat helpers for the web (docs/features/FEATURE_CHAT.md, "Web"): ordering by message id
 * (bigint strings), the message-list reducer (initial page, older pages, catch-up and live
 * events, all inserted by id and deduplicated), list updates from `conversation:activity`
 * and the edit / delete / react rules.
 */

// ── Paths ────────────────────────────────────────────────────────────────────────────────

export const chatListPath = (locale: string) => `/${locale}/private/chat`;
export const chatThreadPath = (locale: string, conversationId: string) =>
  `/${locale}/private/chat/${encodeURIComponent(conversationId)}`;

/** Entry points that only know the other side (profile, group, meetup): resolved on /private/chat. */
export type ChatTarget = { kind: 'dm'; userId: string } | { kind: 'group'; groupId: string } | { kind: 'meetup'; meetupId: string };

export function chatTargetPath(locale: string, target: ChatTarget): string {
  const [key, value] =
    target.kind === 'dm' ? ['user', target.userId] : target.kind === 'group' ? ['group', target.groupId] : ['meetup', target.meetupId];
  return `${chatListPath(locale)}?${key}=${encodeURIComponent(value)}`;
}

/**
 * Where the "Chat" button of a group or meetup page goes. With `conversationId` (sent by
 * GET /groups/:id/overview and GET /meetups/:id when I am in that conversation) straight to the
 * thread; without it (field absent on an older API, or `null`) the ChatResolver walk
 * (`?group=` / `?meetup=`) only if the page thinks I belong to the chat (`eligible`); otherwise
 * `null`: no button.
 */
export function entityChatPath(
  locale: string,
  conversationId: string | null | undefined,
  target: Exclude<ChatTarget, { kind: 'dm' }>,
  eligible: boolean
): string | null {
  if (conversationId) return chatThreadPath(locale, conversationId);
  return eligible ? chatTargetPath(locale, target) : null;
}

/** `?user=` / `?group=` / `?meetup=` of /private/chat, or null for the plain list. */
export function readChatTarget(params: { get(name: string): string | null }): ChatTarget | null {
  const user = params.get('user');
  if (user) return { kind: 'dm', userId: user };
  const group = params.get('group');
  if (group) return { kind: 'group', groupId: group };
  const meetup = params.get('meetup');
  if (meetup) return { kind: 'meetup', meetupId: meetup };
  return null;
}

// ── Ids ──────────────────────────────────────────────────────────────────────────────────

/** Compares two message ids (decimal bigint strings). */
export function compareMessageIds(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

export const isNewerId = (a: string | null | undefined, b: string | null | undefined): boolean =>
  Boolean(a) && (!b || compareMessageIds(a!, b) > 0);

// ── Message list state ───────────────────────────────────────────────────────────────────

/**
 * Inserts `incoming` into `current` by id: a known id is replaced (edited copy, own message
 * echoed by realtime after the POST answered), the rest are added; always oldest → newest.
 */
export function mergeMessages(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return current as ChatMessage[];
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => compareMessageIds(a.id, b.id));
}

/** What a soft-deleted message keeps (same as the API returns it). */
export function asDeleted(message: ChatMessage, at = new Date().toISOString()): ChatMessage {
  return { ...message, body: null, imagePathBase: null, reactions: [], deletedAt: message.deletedAt ?? at };
}

/** Reaction counts from a `message:reaction` payload; `reactedByMe` changes only for my own action. */
export function applyReactionPayload(message: ChatMessage, payload: MessageReactionPayload, myId: string | null): ChatMessage {
  const mine = new Set(message.reactions.filter((r) => r.reactedByMe).map((r) => r.emoji));
  if (payload.actorId === myId) {
    if (payload.added) mine.add(payload.emoji);
    else mine.delete(payload.emoji);
  }
  const reactions: ReactionSummary[] = payload.reactions
    .filter((r) => r.count > 0)
    .map((r) => ({ emoji: r.emoji, count: r.count, reactedByMe: mine.has(r.emoji) }));
  return { ...message, reactions };
}

export interface MessagesState {
  status: 'loading' | 'ready' | 'error';
  items: ChatMessage[];
  /** Older messages exist (scroll up). */
  hasOlder: boolean;
  loadingOlder: boolean;
  olderError: boolean;
}

export const INITIAL_MESSAGES_STATE: MessagesState = {
  status: 'loading',
  items: [],
  hasOlder: false,
  loadingOlder: false,
  olderError: false,
};

export type MessagesAction =
  | { type: 'reset' }
  | { type: 'initial'; items: ChatMessage[]; hasMore: boolean }
  | { type: 'initialError' }
  | { type: 'olderStart' }
  | { type: 'older'; items: ChatMessage[]; hasMore: boolean }
  | { type: 'olderError' }
  /** Catch-up pages, live message:new / edited, answers of my own POST / PATCH. */
  | { type: 'upsert'; items: ChatMessage[] }
  | { type: 'deleted'; messageId: string }
  | { type: 'reaction'; payload: MessageReactionPayload; myId: string | null }
  | { type: 'reactions'; messageId: string; reactions: ReactionSummary[] };

const updateOne = (items: ChatMessage[], id: string, fn: (m: ChatMessage) => ChatMessage): ChatMessage[] => {
  const index = items.findIndex((m) => m.id === id);
  if (index === -1) return items;
  const next = items.slice();
  next[index] = fn(items[index]!);
  return next;
};

export function messagesReducer(state: MessagesState, action: MessagesAction): MessagesState {
  switch (action.type) {
    case 'reset':
      return INITIAL_MESSAGES_STATE;
    case 'initial':
      // Live events may have arrived while the first page was in flight: keep them.
      return { ...state, status: 'ready', items: mergeMessages(action.items, state.items), hasOlder: action.hasMore };
    case 'initialError':
      return { ...state, status: 'error' };
    case 'olderStart':
      return { ...state, loadingOlder: true, olderError: false };
    case 'older':
      return { ...state, loadingOlder: false, items: mergeMessages(state.items, action.items), hasOlder: action.hasMore };
    case 'olderError':
      return { ...state, loadingOlder: false, olderError: true };
    case 'upsert':
      return { ...state, items: mergeMessages(state.items, action.items) };
    case 'deleted':
      return { ...state, items: updateOne(state.items, action.messageId, (m) => asDeleted(m)) };
    case 'reaction':
      return { ...state, items: updateOne(state.items, action.payload.messageId, (m) => applyReactionPayload(m, action.payload, action.myId)) };
    case 'reactions':
      return { ...state, items: updateOne(state.items, action.messageId, (m) => ({ ...m, reactions: action.reactions })) };
    default:
      return state;
  }
}

/** Id of the newest confirmed message (the catch-up cursor and the read watermark). */
export const lastMessageId = (items: readonly ChatMessage[]): string | null => items[items.length - 1]?.id ?? null;

// ── Permissions in the UI ────────────────────────────────────────────────────────────────

const isOwn = (message: ChatMessage, myId: string | null) => Boolean(myId) && message.sender?.userId === myId;
const isLive = (message: ChatMessage) => message.kind === 'user' && !message.deletedAt && !message.hidden;

/** Mine, a user message, not deleted and still inside EDIT_WINDOW_MINUTES. */
export function canEditMessage(message: ChatMessage, myId: string | null, detail: ConversationDetail, now = Date.now()): boolean {
  if (!isOwn(message, myId) || !isLive(message) || !detail.permissions.canWrite) return false;
  return now - Date.parse(message.createdAt) < EDIT_WINDOW_MINUTES * 60_000;
}

/** Mine, or a moderator in group / meetup chats (never in DMs). */
export function canDeleteMessage(message: ChatMessage, myId: string | null, detail: ConversationDetail): boolean {
  if (message.kind !== 'user' || message.deletedAt || message.hidden) return false;
  if (isOwn(message, myId)) return true;
  return detail.kind !== 'dm' && detail.permissions.canModerate;
}

/** React and reply: the conversation is writable and the message visible. */
export function canInteract(message: ChatMessage, detail: ConversationDetail): boolean {
  return detail.permissions.canWrite && isLive(message);
}

// ── Conversation list ────────────────────────────────────────────────────────────────────

/** "99+" above 99 (the backend caps at CHAT_UNREAD_CAP = 100). */
export function formatUnread(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? '99+' : String(Math.floor(count));
}

/** Title of a conversation: the other person, the group or the meetup. */
export function conversationTitle(c: Pick<ConversationSummary, 'kind' | 'otherUser' | 'group' | 'meetup'>, unknownName: string): string {
  if (c.kind === 'dm') return c.otherUser?.name ?? unknownName;
  if (c.kind === 'group') return c.group?.name ?? unknownName;
  return c.meetup?.title ?? unknownName;
}

/** Lower case without accents: "Ángela" matches "angela". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** The list search: every word of `query` appears in the title (accents and case ignored). */
export function matchesSearch(title: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(title);
  return words.every((word) => haystack.includes(word));
}

/** Whether a conversation matches a list filter (null = all). */
export const matchesKind = (c: { kind: ConversationKind }, kind: ConversationKind | null) => kind === null || c.kind === kind;

/**
 * The list after `conversation:activity`: the row moves to the top with the new preview and
 * time. Unread grows by 1 only for a new user message from someone else that I can see, when
 * the conversation is not muted and not the one I am reading (capped at CHAT_UNREAD_CAP).
 * Returns null when the conversation is not in the list (refetch the first page).
 */
export function applyActivity(
  list: readonly ConversationSummary[],
  payload: ConversationActivityPayload,
  { myId, viewingId }: { myId: string | null; viewingId?: string | null }
): ConversationSummary[] | null {
  const index = list.findIndex((c) => c.id === payload.conversationId);
  if (index === -1) return null;
  const current = list[index]!;
  const preview: ChatMessagePreview | null = payload.preview;
  const isNew = isNewerId(payload.lastMessageId, current.lastMessage?.id ?? null);
  const counts =
    isNew &&
    preview !== null &&
    preview.id === payload.lastMessageId &&
    preview.kind === 'user' &&
    !preview.hidden &&
    !preview.deleted &&
    preview.senderId !== myId &&
    !current.isMuted &&
    viewingId !== current.id;
  const updated: ConversationSummary = {
    ...current,
    lastMessage: preview ?? (current.lastMessage ? { ...current.lastMessage, hidden: true, body: null } : null),
    activityAt: payload.lastMessageAt,
    unreadCount: counts ? Math.min(CHAT_UNREAD_CAP, current.unreadCount + 1) : current.unreadCount,
  };
  const rest = list.filter((_, i) => i !== index);
  // Edits / deletions of the last message keep the row where it is.
  if (!isNew) return [...rest.slice(0, index), updated, ...rest.slice(index)];
  return [updated, ...rest];
}

// ── Mute ─────────────────────────────────────────────────────────────────────────────────

export const MUTE_OPTIONS = ['1h', '8h', '1d', 'forever'] as const;
export type MuteOption = (typeof MUTE_OPTIONS)[number];

/**
 * The API takes a future instant (or null to unmute). "Until I unmute" is the far future: the
 * UI treats any year ≥ 9999 as "forever".
 */
export const MUTE_FOREVER = '9999-12-31T00:00:00.000Z';

export function muteUntil(option: MuteOption, now = Date.now()): string {
  const hours = option === '1h' ? 1 : option === '8h' ? 8 : option === '1d' ? 24 : null;
  return hours === null ? MUTE_FOREVER : new Date(now + hours * 3_600_000).toISOString();
}

export const isMutedForever = (mutedUntil: string | null): boolean =>
  Boolean(mutedUntil) && new Date(mutedUntil!).getUTCFullYear() >= 9999;

// ── Days ─────────────────────────────────────────────────────────────────────────────────

/** Consecutive bubbles of the same sender within 5 minutes are grouped (no repeated name / avatar). */
export function groupsWithPrevious(previous: ChatMessage | undefined, message: ChatMessage, timeZone: string): boolean {
  if (!previous || previous.kind !== 'user' || message.kind !== 'user') return false;
  if (previous.hidden || message.hidden) return false;
  if (!previous.sender || previous.sender.userId !== message.sender?.userId) return false;
  if (dayKeyOf(previous.createdAt, timeZone) !== dayKeyOf(message.createdAt, timeZone)) return false;
  return Date.parse(message.createdAt) - Date.parse(previous.createdAt) < 5 * 60_000;
}

/** Sender name colours of group chats (tokens --chat-name-1…6). Full class names for Tailwind. */
export const SENDER_NAME_CLASSES = [
  'text-chat-name-1',
  'text-chat-name-2',
  'text-chat-name-3',
  'text-chat-name-4',
  'text-chat-name-5',
  'text-chat-name-6',
] as const;

/** A stable colour per person (same user → same colour in every chat). */
export function senderNameClass(userId: string | null | undefined): string {
  if (!userId) return 'text-muted-foreground';
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  return SENDER_NAME_CLASSES[hash % SENDER_NAME_CLASSES.length]!;
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|️|‍\p{Extended_Pictographic})*\s*){1,3}$/u;

/** 1–3 emojis and nothing else: shown big and without a bubble (Telegram). */
export function isEmojiOnly(body: string | null | undefined): boolean {
  const text = body?.trim();
  return Boolean(text) && EMOJI_ONLY.test(text!);
}

// ── Errors ───────────────────────────────────────────────────────────────────────────────

/** `details.reason` of a failed chat call. */
export function chatErrorReason(details: unknown): string | null {
  const reason = (details as { reason?: unknown } | null | undefined)?.reason;
  return typeof reason === 'string' ? reason : null;
}

/** Seconds to wait after a 429 rate_limited (at least 1). */
export function retryAfterSeconds(details: unknown): number {
  const value = (details as { retryAfter?: unknown } | null | undefined)?.retryAfter;
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.ceil(value)) : 10;
}
