/**
 * Realtime contract shared by apps/realtime (Socket.IO server), apps/web (client) and the
 * backend (which announces database events on Postgres `NOTIFY ra_events`).
 *
 * Nothing here is relayed from one client to another except `typing`, and only inside a
 * conversation room the sender joined after a membership check. Every other server → client
 * event comes from the database. See docs/features/FEATURE_REALTIME.md.
 */
import type { ChatMessage, ChatMessagePreview, ConversationKind } from './chat';
import type { NotificationEvent } from './notifications';
import type { NotificationType } from './social';

/** The Postgres NOTIFY channel the backend publishes on and the realtime service LISTENs to. */
export const RA_EVENTS_CHANNEL = 'ra_events';

/** Default port of apps/realtime in development. */
export const REALTIME_DEFAULT_PORT = 3003;

/** Socket.IO path. Traefik routes `PathPrefix(/socket.io)` on the api host to apps/realtime. */
export const REALTIME_PATH = '/socket.io';

/** Rooms. `user:<id>` is joined automatically; conversation rooms only after a DB check. */
export const realtimeRooms = {
  user: (userId: string) => `user:${userId}`,
  conversation: (conversationId: string) => `conversation:${conversationId}`,
  group: (groupId: string) => `group:${groupId}`,
  meetup: (meetupId: string) => `meetup:${meetupId}`,
} as const;

// ── Database events (payload of `pg_notify('ra_events', …)`, < 8000 bytes) ─────────────

/** Re-exported so consumers find the whole union here. One per stored row (a repeated id = collapsed). */
export type DbNotificationEvent = NotificationEvent;

export type MessageAction = 'new' | 'edited' | 'deleted' | 'reaction';

/**
 * A chat message was created, edited, soft-deleted or (un)reacted. Ids only (NOTIFY is limited
 * to 8000 bytes): realtime SELECTs the message once and fans it out. `reaction` also carries
 * who reacted, with which emoji, and whether it was added or removed.
 */
export interface DbMessageEvent {
  kind: 'message';
  conversationId: string;
  /** bigint as a string. */
  messageId: string;
  action: MessageAction;
  actorId?: string;
  emoji?: string;
  added?: boolean;
}

export type MembershipScope = 'group' | 'meetup' | 'conversation';
export type MembershipAction = 'removed' | 'added';

/** Someone left or was removed from (or added to) a group, meetup or conversation. */
export interface DbMembershipEvent {
  kind: 'membership';
  userId: string;
  scope: MembershipScope;
  id: string;
  action: MembershipAction;
}

export type DbEvent = DbNotificationEvent | DbMessageEvent | DbMembershipEvent;

export const DB_EVENT_KINDS = ['notification', 'message', 'membership'] as const;
export const MESSAGE_ACTIONS: readonly MessageAction[] = ['new', 'edited', 'deleted', 'reaction'];
export const MEMBERSHIP_SCOPES: readonly MembershipScope[] = ['group', 'meetup', 'conversation'];
export const MEMBERSHIP_ACTIONS: readonly MembershipAction[] = ['removed', 'added'];

// ── Server → client ─────────────────────────────────────────────────────────────────────

export interface NotificationNewPayload {
  id: string;
  type: NotificationType;
  /** True when the row was merged into an existing unread one (replace it, do not prepend). */
  collapsed: boolean;
}

/** Only the counters that changed are present. */
export interface BadgeUpdatePayload {
  notifications?: number;
  friendRequests?: number;
  chat?: number;
}

/**
 * Chat events. `kind` (dm | group | meetup) travels with every payload so DM and group messages
 * never get confused (a Bicicita defect). `message:*` go to the `conversation:<id>` room (sockets
 * that joined after `canJoinConversation`); `conversation:activity` goes to every member's
 * `user:<id>` room (for the conversation list), followed by a debounced `badge:update { chat }`.
 */
/** `message:new` and `message:edited`: the full message as GET …/messages returns it for this viewer. */
export interface MessageEventPayload {
  conversationId: string;
  kind: ConversationKind;
  message: ChatMessage;
}

export interface MessageDeletedPayload {
  conversationId: string;
  kind: ConversationKind;
  messageId: string;
}

/** Reaction counts after the change; `reactedByMe` = (actorId === me) ? added : unchanged. */
export interface MessageReactionPayload {
  conversationId: string;
  kind: ConversationKind;
  messageId: string;
  reactions: { emoji: string; count: number }[];
  actorId: string;
  emoji: string;
  added: boolean;
}

/** To each member's user room: move the conversation to the top of the list. */
export interface ConversationActivityPayload {
  conversationId: string;
  kind: ConversationKind;
  lastMessageId: string;
  lastMessageAt: string;
  /** null when the viewer may not see it (sender blocked either way). */
  preview: ChatMessagePreview | null;
}

export interface TypingPayload {
  conversationId: string;
  userId: string;
  isTyping: boolean;
}

export interface PresenceSnapshotPayload {
  /** Ids of the viewer's friends that are online right now. */
  online: string[];
}

export interface PresenceUpdatePayload {
  userId: string;
  online: boolean;
}

export interface ServerToClientEvents {
  'notification:new': (payload: NotificationNewPayload) => void;
  'badge:update': (payload: BadgeUpdatePayload) => void;
  'message:new': (payload: MessageEventPayload) => void;
  'message:edited': (payload: MessageEventPayload) => void;
  'message:deleted': (payload: MessageDeletedPayload) => void;
  'message:reaction': (payload: MessageReactionPayload) => void;
  'conversation:activity': (payload: ConversationActivityPayload) => void;
  typing: (payload: TypingPayload) => void;
  'presence:snapshot': (payload: PresenceSnapshotPayload) => void;
  'presence:update': (payload: PresenceUpdatePayload) => void;
  /** The access token expired: the server disconnects right after. Refresh and reconnect. */
  'auth:expired': () => void;
}

export type ServerEventName = keyof ServerToClientEvents;

// ── Client → server ─────────────────────────────────────────────────────────────────────

/** Answer of every acknowledged client event. */
export type RealtimeAck = { ok: true } | { ok: false; error: RealtimeAckError };

export type RealtimeAckError = 'invalid' | 'unauthorized' | 'forbidden' | 'rate_limited';

export interface AuthRefreshPayload {
  token: string;
}

export interface ConversationRoomPayload {
  conversationId: string;
}

export interface TypingInput {
  conversationId: string;
  isTyping: boolean;
}

export interface ClientToServerEvents {
  /** New access token (after Supabase refreshed it): extends the socket's session. */
  'auth:refresh': (payload: AuthRefreshPayload, ack?: (result: RealtimeAck) => void) => void;
  'conversation:join': (payload: ConversationRoomPayload, ack?: (result: RealtimeAck) => void) => void;
  'conversation:leave': (payload: ConversationRoomPayload, ack?: (result: RealtimeAck) => void) => void;
  /** Relayed only to a conversation room this socket joined; rate-limited. No ack. */
  typing: (payload: TypingInput) => void;
}

/** Handshake `auth` object: `io(url, { auth: { token } })`. */
export interface RealtimeHandshakeAuth {
  token: string;
}

/** Errors the handshake middleware rejects with (`connect_error` → `err.message`). */
export type RealtimeConnectError = 'unauthorized' | 'blocked' | 'unavailable';
