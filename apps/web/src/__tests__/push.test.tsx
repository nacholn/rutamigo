import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUSH_SW_RESUBSCRIBE_MESSAGE } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import {
  PUSH_PROMPT_SNOOZE_DAYS,
  isPushPromptSnoozed,
  pushSupport,
  requestPushPrompt,
  snoozePushPrompt,
  urlBase64ToUint8Array,
} from '@/lib/push';
import { usePushSubscription } from '@/hooks/usePushSubscription';
import { PushPermissionCard } from '@/components/push/PushPermissionCard';
import { PushPromptHost } from '@/components/push/PushPromptHost';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const VAPID = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';

// ── Fake browser push stack ───────────────────────────────────────────────────

class FakeSubscription {
  constructor(public endpoint: string) {}
  unsubscribe = vi.fn(async () => {
    browser.subscription = null;
    return true;
  });
  toJSON() {
    return { endpoint: this.endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } };
  }
}

const browser = {
  permission: 'default' as NotificationPermission,
  nextPermission: 'granted' as NotificationPermission,
  subscription: null as FakeSubscription | null,
  registered: false,
  listeners: new Set<(e: MessageEvent) => void>(),
};

const pushManager = {
  getSubscription: vi.fn(async () => browser.subscription),
  subscribe: vi.fn(async () => {
    browser.subscription = new FakeSubscription(ENDPOINT);
    return browser.subscription;
  }),
};
const registration = { pushManager };

function installPushStack() {
  vi.stubGlobal('PushManager', function PushManager() {});
  const FakeNotification = function Notification() {} as unknown as Record<string, unknown>;
  Object.defineProperty(FakeNotification, 'permission', { get: () => browser.permission });
  FakeNotification.requestPermission = vi.fn(async () => {
    browser.permission = browser.nextPermission;
    return browser.permission;
  });
  vi.stubGlobal('Notification', FakeNotification);
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn(async () => {
        browser.registered = true;
        return registration;
      }),
      getRegistration: vi.fn(async () => (browser.registered ? registration : undefined)),
      get ready() {
        return Promise.resolve(registration);
      },
      addEventListener: (_: string, fn: (e: MessageEvent) => void) => browser.listeners.add(fn),
      removeEventListener: (_: string, fn: (e: MessageEvent) => void) => browser.listeners.delete(fn),
    },
  });
}

function removePushStack() {
  vi.unstubAllGlobals();
  // happy-dom has no serviceWorker by default.
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(browser, { permission: 'default', nextPermission: 'granted', subscription: null, registered: false });
  browser.listeners.clear();
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', VAPID);
  vi.stubEnv('NEXT_PUBLIC_ENABLE_SW', 'true');
  installPushStack();
  api.mockResolvedValue(ok({}));
});

afterEach(() => {
  vi.unstubAllEnvs();
  removePushStack();
});

// ── lib ───────────────────────────────────────────────────────────────────────

describe('lib/push', () => {
  it('decodes the base64url VAPID key into the 65-byte P-256 point', () => {
    const bytes = urlBase64ToUint8Array(VAPID);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4);
  });

  it('is unconfigured without a VAPID key or with the service worker disabled', () => {
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', '');
    expect(pushSupport()).toBe('unconfigured');
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', VAPID);
    vi.stubEnv('NEXT_PUBLIC_ENABLE_SW', '');
    expect(pushSupport()).toBe('unconfigured'); // NODE_ENV=test, not production
  });

  it('detects support, no support and iOS outside an installed PWA', () => {
    expect(pushSupport()).toBe('supported');
    removePushStack();
    expect(pushSupport()).toBe('unsupported');
    const ios = { navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 }, matchMedia: () => ({ matches: false }) };
    expect(pushSupport(ios as unknown as Window)).toBe('needs_install');
  });

  it('snoozes the prompt for PUSH_PROMPT_SNOOZE_DAYS', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    expect(isPushPromptSnoozed(now)).toBe(false);
    snoozePushPrompt(now);
    expect(isPushPromptSnoozed(new Date(now.getTime() + 86_400_000))).toBe(true);
    expect(isPushPromptSnoozed(new Date(now.getTime() + (PUSH_PROMPT_SNOOZE_DAYS + 1) * 86_400_000))).toBe(false);
  });
});

// ── hook ──────────────────────────────────────────────────────────────────────

describe('usePushSubscription', () => {
  it('starts in default without prompting', async () => {
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('default'));
    expect(Notification.requestPermission).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it('subscribe: asks permission, registers the worker, subscribes with the VAPID key and PUTs it', async () => {
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('default'));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.subscribe();
    });
    expect(outcome).toBe('ok');
    expect(result.current.state).toBe('subscribed');
    expect(navigator.serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    const options = pushManager.subscribe.mock.calls[0] as unknown as [PushSubscriptionOptionsInit];
    expect(options[0].userVisibleOnly).toBe(true);
    expect(options[0].applicationServerKey).toEqual(urlBase64ToUint8Array(VAPID));
    expect(api).toHaveBeenCalledWith('/api/private/push-subscriptions', {
      method: 'PUT',
      json: { endpoint: ENDPOINT, keys: { p256dh: 'p256dh-key', auth: 'auth-key' }, userAgent: expect.any(String) },
    });
  });

  it('subscribe: a refused permission ends in denied and stores nothing', async () => {
    browser.nextPermission = 'denied';
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('default'));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.subscribe();
    });
    expect(outcome).toBe('denied');
    expect(result.current.state).toBe('denied');
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it('subscribe: when the backend refuses, the browser subscription is undone', async () => {
    api.mockResolvedValue({ ok: false, error: 'x', status: 400 });
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('default'));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.subscribe();
    });
    expect(outcome).toBe('error');
    expect(browser.subscription).toBeNull();
    expect(result.current.state).toBe('granted');
  });

  it('an existing subscription is subscribed and re-sent once per session', async () => {
    browser.permission = 'granted';
    browser.registered = true;
    browser.subscription = new FakeSubscription(ENDPOINT);
    const first = renderHook(() => usePushSubscription());
    await waitFor(() => expect(first.result.current.state).toBe('subscribed'));
    expect(api).toHaveBeenCalledTimes(1);
    first.unmount();
    const second = renderHook(() => usePushSubscription());
    await waitFor(() => expect(second.result.current.state).toBe('subscribed'));
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('re-sends after the service worker reports a rotated subscription', async () => {
    browser.permission = 'granted';
    browser.registered = true;
    browser.subscription = new FakeSubscription(ENDPOINT);
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('subscribed'));
    browser.subscription = new FakeSubscription('https://fcm.googleapis.com/fcm/send/rotated');
    await act(async () => {
      for (const fn of browser.listeners) fn(new MessageEvent('message', { data: { type: PUSH_SW_RESUBSCRIBE_MESSAGE } }));
    });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect((api.mock.calls[1][1] as { json: { endpoint: string } }).json.endpoint).toBe(
      'https://fcm.googleapis.com/fcm/send/rotated'
    );
  });

  it('unsubscribe: DELETE on the backend first, then in the browser', async () => {
    browser.permission = 'granted';
    browser.registered = true;
    const subscription = new FakeSubscription(ENDPOINT);
    browser.subscription = subscription;
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('subscribed'));
    api.mockClear();
    api.mockResolvedValue(ok({ deleted: true }));
    await act(async () => {
      await result.current.unsubscribe();
    });
    expect(api).toHaveBeenCalledWith('/api/private/push-subscriptions', { method: 'DELETE', json: { endpoint: ENDPOINT } });
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(result.current.state).toBe('granted');
  });

  it('unsubscribe: keeps the browser subscription when the backend fails', async () => {
    browser.permission = 'granted';
    browser.registered = true;
    const subscription = new FakeSubscription(ENDPOINT);
    browser.subscription = subscription;
    const { result } = renderHook(() => usePushSubscription());
    await waitFor(() => expect(result.current.state).toBe('subscribed'));
    api.mockResolvedValue({ ok: false, error: 'network', status: 0 });
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.unsubscribe();
    });
    expect(outcome).toBe('error');
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
  });
});

// ── card ──────────────────────────────────────────────────────────────────────

describe('PushPermissionCard', () => {
  const card = () => render(<PushPermissionCard />, { wrapper });
  const stateOf = () => document.querySelector('[data-push-state]')?.getAttribute('data-push-state');

  it('default: explains and offers the enable button', async () => {
    card();
    expect(await screen.findByRole('button', { name: es.push.card.enable })).toBeInTheDocument();
    expect(screen.getByText(es.push.card.body)).toBeInTheDocument();
  });

  it('enabling from the button subscribes and toasts', async () => {
    card();
    fireEvent.click(await screen.findByRole('button', { name: es.push.card.enable }));
    expect(await screen.findByRole('button', { name: es.push.card.disable })).toBeInTheDocument();
    expect(toasts.success).toHaveBeenCalledWith(es.push.card.enabledToast);
  });

  it('subscribed: offers to turn it off on this device', async () => {
    browser.permission = 'granted';
    browser.registered = true;
    browser.subscription = new FakeSubscription(ENDPOINT);
    card();
    expect(await screen.findByRole('button', { name: es.push.card.disable })).toBeInTheDocument();
    expect(screen.getByText(es.push.card.enabled)).toBeInTheDocument();
  });

  it('denied: instructions, no button', async () => {
    browser.permission = 'denied';
    card();
    expect(await screen.findByText(es.push.card.denied)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: es.push.card.deniedTitle })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('unsupported: says so, no button', async () => {
    removePushStack();
    card();
    expect(await screen.findByText(es.push.card.unsupported)).toBeInTheDocument();
    expect(stateOf()).toBe('unsupported');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders nothing when push is not configured in this build', async () => {
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', '');
    const { container } = card();
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});

// ── contextual prompt ─────────────────────────────────────────────────────────

describe('PushPromptHost', () => {
  const host = () => render(<PushPromptHost />, { wrapper });

  it('shows nothing on load', async () => {
    host();
    await act(async () => {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens after requestPushPrompt with the reason’s sentence', async () => {
    host();
    act(() => requestPushPrompt('meetup_join'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(es.push.prompt.meetupJoin)).toBeInTheDocument();
  });

  it('"Not now" closes it and snoozes it', async () => {
    host();
    act(() => requestPushPrompt('first_message'));
    expect(await screen.findByText(es.push.prompt.firstMessage)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.push.prompt.later }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(isPushPromptSnoozed()).toBe(true);
    act(() => requestPushPrompt('first_message'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays closed once the user answered the browser (granted or denied)', async () => {
    browser.permission = 'denied';
    host();
    act(() => requestPushPrompt('meetup_join'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

// ── service worker ────────────────────────────────────────────────────────────

type Handler = (event: Record<string, unknown>) => void;

/** Runs public/sw.js against a fake ServiceWorkerGlobalScope and returns its handlers. */
function loadServiceWorker(clientsList: Record<string, unknown>[] = []) {
  const handlers: Record<string, Handler> = {};
  const scope = {
    location: { origin: 'https://rutamigo.com' },
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn;
    },
    skipWaiting: vi.fn(),
    registration: {
      showNotification: vi.fn(async () => undefined),
      pushManager: { subscribe: vi.fn(async () => ({ endpoint: 'new' })) },
    },
    clients: {
      matchAll: vi.fn(async () => clientsList),
      openWindow: vi.fn(async () => null),
      claim: vi.fn(async () => undefined),
    },
    navigator: { setAppBadge: vi.fn(async () => undefined), clearAppBadge: vi.fn(async () => undefined) },
  };
  const source = readFileSync(path.resolve(__dirname, '../../public/sw.js'), 'utf8');
  new Function('self', source)(scope);
  const fire = async (type: string, event: Record<string, unknown>) => {
    let pending: Promise<unknown> = Promise.resolve();
    handlers[type]!({ ...event, waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  };
  return { scope, handlers, fire };
}

describe('public/sw.js', () => {
  const pushEvent = (payload: unknown) => ({ data: { json: () => payload, text: () => JSON.stringify(payload) } });

  it('registers install, activate, push, notificationclick and pushsubscriptionchange (no fetch handler)', () => {
    const { handlers } = loadServiceWorker();
    expect(Object.keys(handlers).sort()).toEqual(['activate', 'install', 'notificationclick', 'push', 'pushsubscriptionchange']);
  });

  it('push: shows the rendered text, tagged by notification id, with the same-site URL and the badge', async () => {
    const { scope, fire } = loadServiceWorker();
    await fire('push', pushEvent({ notificationId: 'n1', type: 'message', title: 'Rutamigo', body: 'Ana te ha enviado un mensaje', url: '/es/private/chat/c1', badgeCount: 3 }));
    expect(scope.registration.showNotification).toHaveBeenCalledWith('Rutamigo', {
      body: 'Ana te ha enviado un mensaje',
      icon: '/icons/icon-192x192.png',
      badge: '/icons/icon-192x192.png',
      tag: 'n1',
      data: { url: 'https://rutamigo.com/es/private/chat/c1', notificationId: 'n1', type: 'message' },
    });
    expect(scope.navigator.setAppBadge).toHaveBeenCalledWith(3);
  });

  it('push: an off-site URL or a broken payload falls back safely', async () => {
    const { scope, fire } = loadServiceWorker();
    await fire('push', pushEvent({ notificationId: 'n2', title: 'X', body: 'Y', url: 'https://evil.example.com/' }));
    const [, options] = scope.registration.showNotification.mock.calls[0] as unknown as [string, { data: { url: string } }];
    expect(options.data.url).toBe('https://rutamigo.com/');
    await fire('push', { data: { json: () => { throw new Error('bad'); }, text: () => 'plain' } });
    expect(scope.registration.showNotification).toHaveBeenLastCalledWith('Rutamigo', expect.objectContaining({ body: 'plain' }));
  });

  it('notificationclick: focuses an open tab and navigates it', async () => {
    const client = { url: 'https://rutamigo.com/es/private', focus: vi.fn(async () => client), navigate: vi.fn(async () => client) };
    const { scope, fire } = loadServiceWorker([client]);
    const notification = { close: vi.fn(), data: { url: 'https://rutamigo.com/es/private/meetups/m1' } };
    await fire('notificationclick', { notification });
    expect(notification.close).toHaveBeenCalled();
    expect(client.focus).toHaveBeenCalled();
    expect(client.navigate).toHaveBeenCalledWith('https://rutamigo.com/es/private/meetups/m1');
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it('notificationclick: opens a window when no tab is open', async () => {
    const { scope, fire } = loadServiceWorker([]);
    await fire('notificationclick', { notification: { close: vi.fn(), data: { url: 'https://rutamigo.com/fr/private/chat/c1' } } });
    expect(scope.clients.openWindow).toHaveBeenCalledWith('https://rutamigo.com/fr/private/chat/c1');
  });

  it('pushsubscriptionchange: re-subscribes with the same key and asks the pages to re-send it', async () => {
    const page = { url: 'https://rutamigo.com/es/private', postMessage: vi.fn() };
    const { scope, fire } = loadServiceWorker([page]);
    const key = new Uint8Array([4, 1, 2]);
    await fire('pushsubscriptionchange', { oldSubscription: { options: { applicationServerKey: key } } });
    expect(scope.registration.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: key });
    expect(page.postMessage).toHaveBeenCalledWith({ type: PUSH_SW_RESUBSCRIBE_MESSAGE });
  });
});
