/**
 * Web Push (Block 7b) shared by backend and web: the request/response shapes of
 * /api/private/push-subscriptions, the push-service allowlist, delivery tuning per type and the
 * payload the service worker receives. See docs/features/FEATURE_PUSH.md.
 */
import type { NotificationType } from './social';

// ── Subscriptions ───────────────────────────────────────────────────────────────

/**
 * Hosts a Web Push endpoint may point to (the browsers' push services). Anything else is
 * rejected: the server POSTs to the endpoint, so an arbitrary URL would be an SSRF vector.
 * An entry starting with `.` matches that domain's subdomains (`.push.apple.com` →
 * `api.push.apple.com`); the others match exactly.
 */
export const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge (Chromium), Opera, Samsung Internet, Android
  'updates.push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari (macOS 13+, iOS 16.4+ installed PWAs)
  '.push.apple.com',
  '.notify.windows.com', // legacy Edge / Windows (WNS)
] as const;

/** Longest endpoint accepted (real ones are ~150–500 chars). */
export const PUSH_ENDPOINT_MAX_LENGTH = 2048;
/** User agent stored with a device (truncated). */
export const PUSH_USER_AGENT_MAX_LENGTH = 512;
/** Devices kept per account: subscribing one more drops the least recently updated. */
export const PUSH_MAX_DEVICES_PER_USER = 20;

/** The host of `endpoint` when it is an https URL on an allowlisted push service, else null. */
export function pushEndpointHost(endpoint: unknown): string | null {
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > PUSH_ENDPOINT_MAX_LENGTH) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const allowed = PUSH_SERVICE_HOSTS.some((entry) =>
    entry.startsWith('.') ? host.endsWith(entry) && host.length > entry.length : host === entry
  );
  return allowed ? host : null;
}

export const isAllowedPushEndpoint = (endpoint: unknown): endpoint is string => pushEndpointHost(endpoint) !== null;

/** Body of PUT /api/private/push-subscriptions (what PushSubscription.toJSON() gives, plus a UA). */
export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string | null;
}

/** Body of DELETE /api/private/push-subscriptions. */
export interface PushUnsubscribeInput {
  endpoint: string;
}

/** One of my devices (never the keys, never the full endpoint). */
export interface PushDevice {
  id: string;
  platform: 'web' | 'android' | 'ios';
  /** Host of the push service, e.g. `fcm.googleapis.com`. */
  service: string | null;
  userAgent: string | null;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  /** Result of the last send (null = never sent). */
  lastSendSuccess: boolean | null;
  /** True when it is the endpoint passed in `?endpoint=` (this browser). */
  current: boolean;
}

/** GET /api/private/push-subscriptions[?endpoint=] */
export interface PushDevicesResult {
  count: number;
  devices: PushDevice[];
}

/** PUT /api/private/push-subscriptions */
export interface PushSubscriptionSaved {
  device: PushDevice;
  /** false when the endpoint already existed (refreshed, possibly moved from another account). */
  created: boolean;
}

/** DELETE /api/private/push-subscriptions (idempotent). */
export interface PushUnsubscribeResult {
  deleted: boolean;
}

/** 400 `{ field, code }` of the subscription endpoints. */
export type PushSubscriptionErrorCode = 'required' | 'invalid' | 'not_allowed' | 'too_long';

// ── Delivery ────────────────────────────────────────────────────────────────────

export type PushUrgency = 'very-low' | 'low' | 'normal' | 'high';

export interface PushDeliveryOptions {
  urgency: PushUrgency;
  /** How long the push service keeps it for an offline device (seconds). */
  ttlSeconds: number;
}

const HOUR = 3600;
const DAY = 24 * HOUR;

const normal: PushDeliveryOptions = { urgency: 'normal', ttlSeconds: DAY };

/**
 * Urgency and TTL per type. Reminders and cancellations are time-critical (high, short TTL:
 * useless once the meetup started); chat is normal with a day of TTL; low-value events low.
 */
export const PUSH_DELIVERY: Record<NotificationType, PushDeliveryOptions> = {
  friend_request: normal,
  friend_accepted: normal,
  group_join_request: normal,
  group_join_approved: normal,
  group_role_changed: { urgency: 'low', ttlSeconds: DAY },
  group_invitation: normal,
  group_suggestion_approved: { urgency: 'low', ttlSeconds: 3 * DAY },
  group_suggestion_rejected: { urgency: 'low', ttlSeconds: 3 * DAY },
  meetup_participant_joined: { urgency: 'low', ttlSeconds: 12 * HOUR },
  meetup_waitlist_promoted: { urgency: 'high', ttlSeconds: 12 * HOUR },
  meetup_updated: { urgency: 'high', ttlSeconds: 12 * HOUR },
  meetup_cancelled: { urgency: 'high', ttlSeconds: 12 * HOUR },
  meetup_reactivated: normal,
  meetup_comment: normal,
  meetup_reminder: { urgency: 'high', ttlSeconds: 2 * HOUR },
  message: normal,
  group_message: normal,
  meetup_message: normal,
};

/**
 * A collapsible notification that collapses into an unread row updated less than this ago is
 * not pushed again (no buzz storm during a chat burst). See FEATURE_PUSH.md.
 */
export const PUSH_COLLAPSE_QUIET_SECONDS = 120;

/** Attempts per outbox row before giving up (5xx, 429, network errors). */
export const PUSH_MAX_ATTEMPTS = 5;

/** Wait before retry N (1-based, after the N-th failed attempt), in seconds. */
export const PUSH_RETRY_BACKOFF_SECONDS = [30, 120, 600, 1800] as const;

/** Outbox retention: finished rows (sent or given up) and stuck pending rows. */
export const PUSH_OUTBOX_RETENTION = { doneDays: 7, pendingDays: 2 } as const;

/** What the service worker receives (JSON, well under the 4 KB push limit). */
export interface PushPayload {
  notificationId: string;
  type: NotificationType;
  /** Already in the recipient's language. */
  title: string;
  body: string;
  /** Same-site path with the locale, e.g. `/es/private/meetups/1`. */
  url: string;
  /** Unread notifications of the recipient (app badge). */
  badgeCount?: number;
}

/** Message the service worker posts to its pages when the browser rotated the subscription. */
export const PUSH_SW_RESUBSCRIBE_MESSAGE = 'ra:push-resubscribe' as const;
