import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  SUPPORTED_LOCALES,
  isNotificationType,
  type NotificationChannel,
  type NotificationItem,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
  type NotificationType,
} from '@rutamigo/config';
import { addDaysToKey, dayKeyOf, todayKey } from './meetups';

/**
 * Notifications on the web (docs/features/FEATURE_NOTIFICATIONS.md, "Web"): the text of every
 * type (rendered from type + data + actor in the viewer's language, never stored), where a tap
 * leads, the Today / This week / Earlier sections and the preferences diff.
 */

// ── Text ───────────────────────────────────────────────────────────────────────

/** Minimal translator over the `notifications` namespace (useTranslations / createTranslator). */
export type NotificationTranslator = (key: string, values?: Record<string, string | number>) => string;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** How many people a collapsed row stands for besides its actor (`data.count` ≥ 2). */
export function othersCount(data: Record<string, unknown>): number {
  const count = data.count;
  return typeof count === 'number' && Number.isFinite(count) && count > 1 ? Math.floor(count) - 1 : 0;
}

const MEETUP_CHANGES = ['startsAt', 'municipality', 'meetingPoint'] as const;

/**
 * The translated sentence of a notification. `locale` joins lists ("date and place").
 * Unknown types (a newer backend) fall back to a generic line.
 */
export function notificationText(t: NotificationTranslator, item: NotificationItem, locale: string): string {
  const data = item.data ?? {};
  const actor = item.actor?.name || t('someone');
  const title = str(data.title) || t('untitled');
  const group = str(data.groupName) || str(data.name) || t('untitled');

  if (!isNotificationType(item.type)) return t('fallback');

  switch (item.type) {
    case 'friend_request':
    case 'friend_accepted':
    case 'meetup_waitlist_promoted':
    case 'meetup_reactivated':
      return t(`types.${item.type}`, { actor, title });
    case 'group_join_request':
    case 'group_join_approved':
    case 'group_invitation':
    case 'group_suggestion_approved':
      return t(`types.${item.type}`, { actor, group });
    case 'group_role_changed':
      return t('types.group_role_changed', { group, role: str(data.role) || 'member' });
    case 'group_suggestion_rejected': {
      const note = str(data.note).trim();
      return t('types.group_suggestion_rejected', { group, note, hasNote: note ? 'true' : 'false' });
    }
    case 'meetup_participant_joined':
      return t('types.meetup_participant_joined', {
        actor,
        title,
        status: str(data.status) || 'going',
        others: othersCount(data),
      });
    case 'meetup_updated': {
      const raw = Array.isArray(data.changes) ? data.changes : [];
      const labels = MEETUP_CHANGES.filter((c) => raw.includes(c)).map((c) => t(`changes.${c}`));
      const changes = labels.length ? new Intl.ListFormat(locale, { type: 'conjunction' }).format(labels) : '';
      return t('types.meetup_updated', { title, changes, hasChanges: changes ? 'true' : 'false' });
    }
    case 'meetup_cancelled': {
      const reason = str(data.reason).trim();
      const code = str(data.reasonCode);
      return t('types.meetup_cancelled', {
        title,
        reason,
        reasonCode: code === 'series_changed' || code === 'series_ended' ? code : reason ? 'reason' : 'none',
      });
    }
    case 'meetup_comment':
      return t('types.meetup_comment', { actor, title, reply: data.reply === true ? 'true' : 'false' });
    case 'meetup_reminder': {
      const { day, time } = reminderWhen(str(data.startsAt), str(data.timezone), locale);
      return t('types.meetup_reminder', { title, day, time, window: data.window === '2h' ? '2h' : '24h' });
    }
    case 'message':
      return t('types.message', { actor, count: messageCount(data) });
    case 'group_message':
      return t('types.group_message', { actor, group, count: messageCount(data) });
    case 'meetup_message':
      return t('types.meetup_message', { actor, title, count: messageCount(data) });
  }
}

/** How many messages a chat notification stands for (collapsed per conversation; ≥ 1). */
export function messageCount(data: Record<string, unknown>): number {
  const count = data.count;
  return typeof count === 'number' && Number.isFinite(count) && count > 1 ? Math.floor(count) : 1;
}

/**
 * Weekday and time of a reminder's `startsAt` in the meetup's zone (`data.timezone`, else the
 * browser's): the meetup's local time is what matters, wherever the reader is.
 */
export function reminderWhen(startsAt: string, timeZone: string, locale: string): { day: string; time: string } {
  const date = new Date(startsAt);
  if (!startsAt || Number.isNaN(date.getTime())) return { day: '—', time: '—' };
  const zone = (() => {
    if (!timeZone) return undefined;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      return timeZone;
    } catch {
      return undefined;
    }
  })();
  return {
    day: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: zone }).format(date),
    time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).format(date),
  };
}

// ── Navigation ─────────────────────────────────────────────────────────────────

/**
 * In-app href for a notification's locale-less `actionUrl` (`/private/meetups/1` →
 * `/es/private/meetups/1`). Only same-site paths: anything else (absolute URLs, `//host`) is
 * dropped. A path that already carries a locale is kept as is.
 */
export function notificationHref(actionUrl: string | null | undefined, locale: string): string | null {
  if (typeof actionUrl !== 'string' || !actionUrl.startsWith('/') || actionUrl.startsWith('//')) return null;
  const first = actionUrl.split(/[/?#]/)[1] ?? '';
  if ((SUPPORTED_LOCALES as readonly string[]).includes(first)) return actionUrl;
  return `/${locale}${actionUrl}`;
}

// ── Sections ───────────────────────────────────────────────────────────────────

export const NOTIFICATION_SECTIONS = ['today', 'week', 'earlier'] as const;
export type NotificationSection = (typeof NOTIFICATION_SECTIONS)[number];

/** Today, the 6 days before (this week) or earlier, by wall-clock day in `timeZone`. */
export function notificationSection(createdAt: string, timeZone: string, now: Date = new Date()): NotificationSection {
  const day = dayKeyOf(createdAt, timeZone);
  const today = todayKey(timeZone, now);
  if (day >= today) return 'today';
  if (day >= addDaysToKey(today, -6)) return 'week';
  return 'earlier';
}

export interface NotificationGroup {
  section: NotificationSection;
  items: NotificationItem[];
}

/** Consecutive runs per section (the list comes newest first). */
export function groupNotifications(
  items: readonly NotificationItem[],
  timeZone: string,
  now: Date = new Date()
): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  for (const item of items) {
    const section = notificationSection(item.createdAt, timeZone, now);
    const last = groups[groups.length - 1];
    if (last && last.section === section) last.items.push(item);
    else groups.push({ section, items: [item] });
  }
  return groups;
}

/**
 * First occurrence of each id. A collapsed row moves to the top, so with pages already loaded
 * it can come back in a later page.
 */
export function dedupeNotifications(items: readonly NotificationItem[]): NotificationItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** `before` for POST /read-all: the newest loaded createdAt (null when nothing is loaded). */
export function newestCreatedAt(items: readonly NotificationItem[]): string | null {
  let newest: string | null = null;
  for (const item of items) {
    if (newest === null || Date.parse(item.createdAt) > Date.parse(newest)) newest = item.createdAt;
  }
  return newest;
}

// ── Preferences ────────────────────────────────────────────────────────────────

/** Settings sections with at least one type. */
export const visibleNotificationCategories = () => NOTIFICATION_CATEGORIES.filter((c) => c.types.length > 0);

/** Channels the settings screen edits. Email is not sent yet: hidden (docs). */
export const EDITABLE_NOTIFICATION_CHANNELS = ['inApp', 'push'] as const satisfies readonly NotificationChannel[];

/** Only what differs from the saved set: the PATCH body. */
export function preferencesPatch(
  saved: NotificationPreferences,
  draft: NotificationPreferences
): NotificationPreferencesPatch {
  const patch: NotificationPreferencesPatch = {};
  for (const type of Object.keys(draft) as NotificationType[]) {
    for (const channel of NOTIFICATION_CHANNELS) {
      const value = draft[type]?.[channel];
      if (typeof value === 'boolean' && value !== saved[type]?.[channel]) {
        patch[type] = { ...patch[type], [channel]: value };
      }
    }
  }
  return patch;
}

/** The type of a 400 `{ field: '<type>' | '<type>.<channel>', code }`, if it names one. */
export function preferencesErrorType(details: unknown): NotificationType | null {
  if (!details || typeof details !== 'object') return null;
  const field = (details as { field?: unknown }).field;
  if (typeof field !== 'string') return null;
  const type = field.split('.')[0];
  return isNotificationType(type) ? type : null;
}
