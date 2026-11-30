/**
 * Notifications shared by backend and web: preferences per type and channel, UI categories,
 * the API item shape and the validator of a preferences patch.
 *
 * The database stores only `type` + references + `data`; the web renders the translated text
 * from the type (`notifications.types.<type>` in messages/{es,en,fr}.json).
 */
import { NOTIFICATION_TYPES, type NotificationType } from './social';
import type { UserSummary } from './types';

export function isNotificationType(value: unknown): value is NotificationType {
  return typeof value === 'string' && (NOTIFICATION_TYPES as readonly string[]).includes(value);
}

// ── Channels and preferences ────────────────────────────────────────────────────

export const NOTIFICATION_CHANNELS = ['inApp', 'push', 'email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export type NotificationChannelPreferences = Record<NotificationChannel, boolean>;

/** Every type with every channel (what GET /api/private/notification-preferences returns). */
export type NotificationPreferences = Record<NotificationType, NotificationChannelPreferences>;

/** Body of PATCH /api/private/notification-preferences: only what changes. */
export type NotificationPreferencesPatch = Partial<
  Record<NotificationType, Partial<NotificationChannelPreferences>>
>;

const on = (push: boolean): NotificationChannelPreferences => ({ inApp: true, push, email: false });

/**
 * Defaults per type. In-app is on for everything. Push is on except for the noisy
 * `meetup_participant_joined` (it collapses anyway). Email is off: nothing sends email yet.
 */
export const NOTIFICATION_DEFAULTS: NotificationPreferences = {
  friend_request: on(true),
  friend_accepted: on(true),
  group_join_request: on(true),
  group_join_approved: on(true),
  group_role_changed: on(true),
  group_invitation: on(true),
  group_suggestion_approved: on(true),
  group_suggestion_rejected: on(true),
  meetup_participant_joined: on(false),
  meetup_waitlist_promoted: on(true),
  meetup_updated: on(true),
  meetup_cancelled: on(true),
  meetup_reactivated: on(true),
  meetup_comment: on(true),
  meetup_reminder: on(true),
  message: on(true),
  group_message: on(true),
  meetup_message: on(true),
};

/**
 * Settings screen sections, in order. Every type is in exactly one category (tested).
 * The UI hides empty categories.
 */
export const NOTIFICATION_CATEGORY_IDS = ['social', 'groups', 'meetups', 'messages'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORY_IDS)[number];

export const NOTIFICATION_CATEGORIES: readonly {
  id: NotificationCategory;
  types: readonly NotificationType[];
}[] = [
  { id: 'social', types: ['friend_request', 'friend_accepted'] },
  {
    id: 'groups',
    types: [
      'group_join_request',
      'group_join_approved',
      'group_role_changed',
      'group_invitation',
      'group_suggestion_approved',
      'group_suggestion_rejected',
    ],
  },
  {
    id: 'meetups',
    types: [
      'meetup_participant_joined',
      'meetup_waitlist_promoted',
      'meetup_updated',
      'meetup_cancelled',
      'meetup_reactivated',
      'meetup_comment',
      'meetup_reminder',
    ],
  },
  { id: 'messages', types: ['message', 'group_message', 'meetup_message'] },
];

export function notificationCategoryOf(type: NotificationType): NotificationCategory {
  return NOTIFICATION_CATEGORIES.find((c) => c.types.includes(type))?.id ?? 'social';
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Stored preferences (profiles.notification_preferences, possibly partial or with stale keys)
 * merged over the defaults. Unknown types and non-boolean values are ignored.
 */
export function mergeNotificationPreferences(stored: unknown): NotificationPreferences {
  const source = isPlainObject(stored) ? stored : {};
  const merged = {} as NotificationPreferences;
  for (const type of NOTIFICATION_TYPES) {
    const saved = source[type];
    const channels = { ...NOTIFICATION_DEFAULTS[type] };
    if (isPlainObject(saved)) {
      for (const channel of NOTIFICATION_CHANNELS) {
        if (typeof saved[channel] === 'boolean') channels[channel] = saved[channel];
      }
    }
    merged[type] = channels;
  }
  return merged;
}

export type NotificationPreferencesError = {
  ok: false;
  /** `<type>` or `<type>.<channel>`. */
  field: string;
  code: 'invalid_body' | 'unknown_type' | 'invalid_channels' | 'unknown_channel' | 'not_boolean';
};

export type NotificationPreferencesParseResult =
  | { ok: true; value: NotificationPreferencesPatch }
  | NotificationPreferencesError;

/** Validates a partial `{ [type]: { inApp?, push?, email? } }`. */
export function parseNotificationPreferencesPatch(value: unknown): NotificationPreferencesParseResult {
  if (!isPlainObject(value)) return { ok: false, field: 'body', code: 'invalid_body' };
  const patch: NotificationPreferencesPatch = {};
  for (const [type, channels] of Object.entries(value)) {
    if (!isNotificationType(type)) return { ok: false, field: type, code: 'unknown_type' };
    if (!isPlainObject(channels)) return { ok: false, field: type, code: 'invalid_channels' };
    const parsed: Partial<NotificationChannelPreferences> = {};
    for (const [channel, enabled] of Object.entries(channels)) {
      if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(channel)) {
        return { ok: false, field: `${type}.${channel}`, code: 'unknown_channel' };
      }
      if (typeof enabled !== 'boolean') {
        return { ok: false, field: `${type}.${channel}`, code: 'not_boolean' };
      }
      parsed[channel as NotificationChannel] = enabled;
    }
    patch[type] = parsed;
  }
  return { ok: true, value: patch };
}

// ── Collapsing and retention ────────────────────────────────────────────────────

/**
 * Types where a new event updates the recipient's unread notification for the same related
 * entity (within NOTIFICATION_COLLAPSE_WINDOW_HOURS) instead of adding another row. The row
 * gets the latest actor and `data.count` (≥ 2) = how many events it stands for.
 *
 * The key is (user_id, type, related_type, related_id), so the three chat types collapse per
 * conversation only if the chat block passes `relatedType: 'conversation'` and
 * `relatedId: <conversation uuid>` (see FEATURE_NOTIFICATIONS.md). Never delete their rows per
 * message: a collapsed row stands for several messages.
 */
export const COLLAPSIBLE_NOTIFICATION_TYPES: readonly NotificationType[] = [
  'meetup_participant_joined',
  'message',
  'group_message',
  'meetup_message',
];
export const NOTIFICATION_COLLAPSE_WINDOW_HOURS = 6;

/** `data.window` of a `meetup_reminder`: sent 24 h and 2 h before `starts_at` (the worker). */
export const MEETUP_REMINDER_WINDOWS = ['24h', '2h'] as const;
export type MeetupReminderWindow = (typeof MEETUP_REMINDER_WINDOWS)[number];

/** pruneOldNotifications: read rows older than readDays, unread older than unreadDays. */
export const NOTIFICATION_RETENTION = { readDays: 90, unreadDays: 180 } as const;

// ── API shapes ──────────────────────────────────────────────────────────────────

export const NOTIFICATIONS_DEFAULT_LIMIT = 20;
export const NOTIFICATIONS_MAX_LIMIT = 50;

/** What `related_type` can hold. */
export const NOTIFICATION_RELATED_TYPES = [
  'friend_request',
  'group',
  'group_invitation',
  'group_suggestion',
  'meetup',
  /** Chat conversation (DM, group or meetup chat): the collapsing key of the message types. */
  'conversation',
] as const;
export type NotificationRelatedType = (typeof NOTIFICATION_RELATED_TYPES)[number];

/** One item of GET /api/private/notifications (`CursorPage<NotificationItem>`). */
export interface NotificationItem {
  id: string;
  type: NotificationType;
  /** Who caused it. Null for system/admin events, inactive accounts and blocks either way. */
  actor: UserSummary | null;
  relatedType: NotificationRelatedType | null;
  relatedId: string | null;
  /** Locale-less web path, e.g. `/private/meetups/{id}`. */
  actionUrl: string | null;
  /** Values for the text (see FEATURE_NOTIFICATIONS.md); `count` ≥ 2 on collapsed rows. */
  data: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

/** GET /api/private/notifications/unread-count. */
export interface NotificationUnreadCount {
  count: number;
}

/** PATCH /api/private/notifications/:id. */
export interface NotificationReadState {
  id: string;
  isRead: boolean;
  readAt: string | null;
  unreadCount: number;
}

/** POST /api/private/notifications/read-all. */
export interface NotificationsReadAllResult {
  updated: number;
  unreadCount: number;
}

/** DELETE /api/private/notifications/:id. */
export interface NotificationDeleteResult {
  id: string;
  deleted: true;
  unreadCount: number;
}

/** Payload of `pg_notify('ra_events', …)` for each delivered notification (< 8000 bytes). */
export interface NotificationEvent {
  kind: 'notification';
  userId: string;
  id: string;
  type: NotificationType;
}
