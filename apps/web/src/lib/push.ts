import type { PushSubscriptionInput } from '@rutamigo/config';
import { readStorage, writeStorage } from './storage';

/**
 * Web Push on the web (Block 7b, docs/features/FEATURE_PUSH.md): feature detection, the service
 * worker registration, the VAPID key and the contextual prompt (never on first load).
 */

/** Where the browser stands, before asking anything. */
export type PushSupport = 'supported' | 'unsupported' | 'needs_install' | 'unconfigured';

/** The public VAPID key baked at build time (NEXT_PUBLIC_VAPID_PUBLIC_KEY, same as the backend's). */
export const vapidPublicKey = (): string => process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';

/** The service worker only runs in production builds, or in dev with NEXT_PUBLIC_ENABLE_SW=true. */
export const isServiceWorkerEnabled = (): boolean =>
  process.env.NODE_ENV === 'production' || process.env.NEXT_PUBLIC_ENABLE_SW === 'true';

export const SERVICE_WORKER_URL = '/sw.js';

/** iPhone / iPad (iPadOS reports itself as a Mac with touch). */
export function isIos(nav: Navigator = navigator): boolean {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

/** Launched as an installed app (home-screen PWA). */
export function isStandalone(win: Window = window): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || win.matchMedia?.('(display-mode: standalone)').matches === true;
}

export function pushSupport(win: Window | undefined = typeof window === 'undefined' ? undefined : window): PushSupport {
  if (!win) return 'unsupported';
  if (!vapidPublicKey() || !isServiceWorkerEnabled()) return 'unconfigured';
  const capable = 'serviceWorker' in win.navigator && 'PushManager' in win && 'Notification' in win;
  // iOS / iPadOS 16.4+ only exposes Web Push to installed PWAs.
  if (!capable) return isIos(win.navigator) && !isStandalone(win) ? 'needs_install' : 'unsupported';
  return 'supported';
}

/** base64url (VAPID public key) → bytes for PushManager.subscribe. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Registers /sw.js (scope /). Null when disabled or the browser refuses. */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isServiceWorkerEnabled() || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: '/' });
  } catch {
    return null;
  }
}

/** The body of PUT /api/private/push-subscriptions from a browser subscription. */
export function subscriptionBody(subscription: PushSubscription): PushSubscriptionInput | null {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) return null;
  return {
    endpoint: json.endpoint,
    keys: { p256dh, auth },
    userAgent: typeof navigator === 'undefined' ? null : navigator.userAgent.slice(0, 512),
  };
}

// ── Contextual prompt ──────────────────────────────────────────────────────────

/** Why the app offers push right now (decides the sentence of the prompt). */
export type PushPromptReason = 'meetup_join' | 'first_message';

export const PUSH_PROMPT_EVENT = 'ra:push-prompt';
const DISMISSED_KEY = 'push_prompt_dismissed_at';
/** "Not now" keeps the prompt away for this long. */
export const PUSH_PROMPT_SNOOZE_DAYS = 30;

/**
 * Asks the shell to offer push (PushPromptHost). Call it after an action that makes push
 * valuable (joining a meetup, sending a message), never on load. The host decides whether to
 * show anything (supported, permission not decided, not snoozed).
 */
export function requestPushPrompt(reason: PushPromptReason): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<PushPromptReason>(PUSH_PROMPT_EVENT, { detail: reason }));
}

export function snoozePushPrompt(now: Date = new Date()): void {
  writeStorage(DISMISSED_KEY, now.toISOString());
}

export function isPushPromptSnoozed(now: Date = new Date()): boolean {
  const at = Date.parse(readStorage(DISMISSED_KEY) ?? '');
  return Number.isFinite(at) && now.getTime() - at < PUSH_PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

/** Re-sent the current subscription to the backend at most once per session per endpoint. */
const SYNCED_KEY = 'push_synced_endpoint';
export const wasSyncedThisSession = (endpoint: string) => readStorage(SYNCED_KEY, { session: true }) === endpoint;
export const markSyncedThisSession = (endpoint: string | null) => writeStorage(SYNCED_KEY, endpoint, { session: true });
