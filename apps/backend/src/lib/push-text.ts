import { IntlMessageFormat } from 'intl-messageformat';
import {
  DEFAULT_LOCALE,
  PUSH_TEXTS,
  SUPPORTED_LOCALES,
  isNotificationType,
  isSupportedLocale,
  type NotificationType,
  type SupportedLocale,
} from '@rutamigo/config';

/**
 * The text of a push, in the recipient's language (Block 7b, docs/features/FEATURE_PUSH.md).
 *
 * A service worker cannot run the web's i18n reliably, so the worker renders the sentence here
 * from the same ICU messages the web uses (`PUSH_TEXTS`, generated from
 * apps/web/src/messages/*.json and kept in sync by a test) and the same values the web's
 * `notificationText()` (apps/web/src/lib/notifications.ts) passes. Keep both in step.
 */

/** Title of every push: the brand (the sentence goes in the body). */
export const PUSH_TITLE = 'Rutamigo';

export interface PushTextInput {
  type: string;
  data: Record<string, unknown> | null;
  /** The actor's display name when visible, else null ("Someone"). */
  actorName: string | null;
  locale: string | null;
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const formatters = new Map<string, IntlMessageFormat>();

function format(locale: SupportedLocale, message: string, values: Record<string, string | number>): string {
  const key = `${locale}\u0000${message}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new IntlMessageFormat(message, locale);
    formatters.set(key, formatter);
  }
  const result = formatter.format(values);
  return typeof result === 'string' ? result : String(result);
}

export const pushLocale = (locale: string | null | undefined): SupportedLocale =>
  isSupportedLocale(locale) ? locale : DEFAULT_LOCALE;

/** Same as the web's othersCount: people besides the actor of a collapsed row. */
function othersCount(data: Record<string, unknown>): number {
  const count = data.count;
  return typeof count === 'number' && Number.isFinite(count) && count > 1 ? Math.floor(count) - 1 : 0;
}

/** Same as the web's messageCount: messages a chat notification stands for (≥ 1). */
function messageCount(data: Record<string, unknown>): number {
  const count = data.count;
  return typeof count === 'number' && Number.isFinite(count) && count > 1 ? Math.floor(count) : 1;
}

/** Intl.ListFormat is ES2021; the backend compiles against the ES2020 lib (Node has it). */
const ListFormat = (Intl as unknown as {
  ListFormat: new (locale: string, options: { type: 'conjunction' }) => { format(list: string[]): string };
}).ListFormat;

const MEETUP_CHANGES = ['startsAt', 'municipality', 'meetingPoint'] as const;

/** Weekday and time of a reminder in the meetup's zone (the web's reminderWhen). */
export function reminderWhen(startsAt: string, timeZone: string, locale: string): { day: string; time: string } {
  const date = new Date(startsAt);
  if (!startsAt || Number.isNaN(date.getTime())) return { day: '—', time: '—' };
  let zone: string | undefined;
  if (timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      zone = timeZone;
    } catch {
      zone = undefined;
    }
  }
  return {
    day: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: zone }).format(date),
    time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).format(
      date
    ),
  };
}

function valuesFor(
  type: NotificationType,
  data: Record<string, unknown>,
  actor: string,
  locale: SupportedLocale
): Record<string, string | number> {
  const texts = PUSH_TEXTS[locale];
  const title = str(data.title) || texts.untitled;
  const group = str(data.groupName) || str(data.name) || texts.untitled;
  switch (type) {
    case 'friend_request':
    case 'friend_accepted':
    case 'meetup_waitlist_promoted':
    case 'meetup_reactivated':
      return { actor, title };
    case 'group_join_request':
    case 'group_join_approved':
    case 'group_invitation':
    case 'group_suggestion_approved':
      return { actor, group };
    case 'group_role_changed':
      return { group, role: str(data.role) || 'member' };
    case 'group_suggestion_rejected': {
      const note = str(data.note).trim();
      return { group, note, hasNote: note ? 'true' : 'false' };
    }
    case 'meetup_participant_joined':
      return { actor, title, status: str(data.status) || 'going', others: othersCount(data) };
    case 'meetup_updated': {
      const raw = Array.isArray(data.changes) ? data.changes : [];
      const labels = MEETUP_CHANGES.filter((c) => raw.includes(c)).map((c) => texts.changes[c]);
      const changes = labels.length ? new ListFormat(locale, { type: 'conjunction' }).format(labels) : '';
      return { title, changes, hasChanges: changes ? 'true' : 'false' };
    }
    case 'meetup_cancelled': {
      const reason = str(data.reason).trim();
      const code = str(data.reasonCode);
      return {
        title,
        reason,
        reasonCode: code === 'series_changed' || code === 'series_ended' ? code : reason ? 'reason' : 'none',
      };
    }
    case 'meetup_comment':
      return { actor, title, reply: data.reply === true ? 'true' : 'false' };
    case 'meetup_reminder': {
      const { day, time } = reminderWhen(str(data.startsAt), str(data.timezone), locale);
      return { title, day, time, window: data.window === '2h' ? '2h' : '24h' };
    }
    case 'message':
      return { actor, count: messageCount(data) };
    case 'group_message':
      return { actor, group, count: messageCount(data) };
    case 'meetup_message':
      return { actor, title, count: messageCount(data) };
  }
}

/** `{ title, body }` of a push. Unknown types or a broken message fall back to a generic line. */
export function renderPushText({ type, data, actorName, locale: rawLocale }: PushTextInput): {
  title: string;
  body: string;
} {
  const locale = pushLocale(rawLocale);
  const texts = PUSH_TEXTS[locale];
  if (!isNotificationType(type)) return { title: PUSH_TITLE, body: texts.fallback };
  try {
    const actor = actorName?.trim() || texts.someone;
    const body = format(locale, texts.types[type], valuesFor(type, data ?? {}, actor, locale));
    return { title: PUSH_TITLE, body };
  } catch (error) {
    console.error('[Push] Failed to render a push text:', error);
    return { title: PUSH_TITLE, body: texts.fallback };
  }
}

/**
 * The URL a push opens: the notification's locale-less `actionUrl` with the recipient's locale
 * (the web's notificationHref). Only same-site paths; anything else opens the inbox.
 */
export function pushUrl(actionUrl: string | null | undefined, rawLocale: string | null | undefined): string {
  const locale = pushLocale(rawLocale);
  if (typeof actionUrl !== 'string' || !actionUrl.startsWith('/') || actionUrl.startsWith('//')) {
    return `/${locale}/private/notifications`;
  }
  const first = actionUrl.split(/[/?#]/)[1] ?? '';
  if ((SUPPORTED_LOCALES as readonly string[]).includes(first)) return actionUrl;
  return `/${locale}${actionUrl}`;
}
