'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PUSH_SW_RESUBSCRIBE_MESSAGE,
  type PushSubscriptionSaved,
  type PushUnsubscribeResult,
} from '@rutamigo/config';
import { privateApi } from '@/lib/api';
import {
  markSyncedThisSession,
  pushSupport,
  registerServiceWorker,
  subscriptionBody,
  urlBase64ToUint8Array,
  vapidPublicKey,
  wasSyncedThisSession,
} from '@/lib/push';

/**
 * This browser's Web Push state and the actions on it (docs/features/FEATURE_PUSH.md).
 *
 * - `unconfigured` (no VAPID key / service worker disabled), `unsupported`, `needs_install`
 *   (iOS outside an installed PWA): nothing to offer.
 * - `denied`: the user blocked notifications; only browser settings can undo it.
 * - `default` (never asked) / `granted` (allowed but no subscription): offer `subscribe()`.
 * - `subscribed`: offer `unsubscribe()`.
 *
 * Reading the state never prompts. An existing subscription is re-sent to the backend once per
 * session (keys may have rotated, or it was removed server-side after a 410), and again when
 * the service worker reports `pushsubscriptionchange` (it cannot authenticate by itself).
 */
export type PushState =
  | 'loading'
  | 'unconfigured'
  | 'unsupported'
  | 'needs_install'
  | 'denied'
  | 'default'
  | 'granted'
  | 'subscribed';

export type PushActionResult = 'ok' | 'denied' | 'error';

async function currentRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration('/')) ?? null;
  } catch {
    return null;
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await currentRegistration();
  try {
    return (await registration?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

async function saveSubscription(subscription: PushSubscription): Promise<boolean> {
  const body = subscriptionBody(subscription);
  if (!body) return false;
  const res = await privateApi<PushSubscriptionSaved>('/api/private/push-subscriptions', { method: 'PUT', json: body });
  if (res.ok) markSyncedThisSession(body.endpoint);
  return res.ok;
}

export function usePushSubscription() {
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  const refresh = useCallback(async (): Promise<PushState> => {
    const support = pushSupport();
    let next: PushState;
    if (support !== 'supported') next = support;
    else if (Notification.permission === 'denied') next = 'denied';
    else {
      const subscription = Notification.permission === 'granted' ? await currentSubscription() : null;
      if (subscription) {
        next = 'subscribed';
        if (!wasSyncedThisSession(subscription.endpoint)) await saveSubscription(subscription);
      } else {
        next = Notification.permission === 'granted' ? 'granted' : 'default';
      }
    }
    if (mounted.current) setState(next);
    return next;
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    if (pushSupport() !== 'supported') {
      return () => {
        mounted.current = false;
      };
    }
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: unknown } | null)?.type === PUSH_SW_RESUBSCRIBE_MESSAGE) {
        markSyncedThisSession(null);
        void refresh();
      }
    };
    const container = navigator.serviceWorker;
    container.addEventListener('message', onMessage);
    return () => {
      mounted.current = false;
      container.removeEventListener('message', onMessage);
    };
  }, [refresh]);

  /** Asks for permission if needed (must run from a user gesture), subscribes and registers it. */
  const subscribe = useCallback(async (): Promise<PushActionResult> => {
    if (pushSupport() !== 'supported') return 'error';
    setBusy(true);
    try {
      const permission =
        Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (permission !== 'granted') {
        if (mounted.current) setState(permission === 'denied' ? 'denied' : 'default');
        return 'denied';
      }
      const registration = (await currentRegistration()) ?? (await registerServiceWorker());
      if (!registration) return 'error';
      const ready = await navigator.serviceWorker.ready;
      const subscription =
        (await ready.pushManager.getSubscription()) ??
        (await ready.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey()),
        }));
      if (!(await saveSubscription(subscription))) {
        // Not stored server-side: do not leave a subscription nobody will ever push to.
        await subscription.unsubscribe().catch(() => false);
        if (mounted.current) setState('granted');
        return 'error';
      }
      if (mounted.current) setState('subscribed');
      return 'ok';
    } catch {
      await refresh();
      return 'error';
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [refresh]);

  /** Stops push on this browser: removes it server-side first, then in the browser. */
  const unsubscribe = useCallback(async (): Promise<PushActionResult> => {
    setBusy(true);
    try {
      const subscription = await currentSubscription();
      if (!subscription) {
        await refresh();
        return 'ok';
      }
      const res = await privateApi<PushUnsubscribeResult>('/api/private/push-subscriptions', {
        method: 'DELETE',
        json: { endpoint: subscription.endpoint },
      });
      if (!res.ok) return 'error';
      await subscription.unsubscribe().catch(() => false);
      markSyncedThisSession(null);
      if (mounted.current) setState('granted');
      return 'ok';
    } catch {
      return 'error';
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [refresh]);

  return { state, busy, subscribe, unsubscribe, refresh };
}
