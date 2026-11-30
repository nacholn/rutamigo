import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { NotificationItem, NotificationNewPayload } from '@rutamigo/config';
import { RealtimeProvider, useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';
import { ShellBadgesProvider, useShellBadges } from '@/contexts/ShellBadgesContext';
import { mergeFreshPage, useLiveNotifications } from '@/hooks/useLiveNotifications';
import { ChatBadgeSync } from '@/hooks/useChatBadge';
import { usePresence } from '@/hooks/usePresence';
import { privateApi } from '@/lib/api';
import { PresenceStore, badgePatch, realtimeUrl, reconnectDelay } from '@/lib/realtime';

type Listener = (...args: unknown[]) => void;

/** Minimal stand-in for a socket.io-client Socket. */
class FakeSocket {
  listeners = new Map<string, Set<Listener>>();
  connected = false;
  active = true;
  emitted: { event: string; args: unknown[] }[] = [];
  connect = vi.fn(() => {
    this.active = true;
    return this;
  });
  disconnect = vi.fn(() => {
    this.connected = false;
    this.active = false;
    return this;
  });
  on(event: string, fn: Listener) {
    const set = this.listeners.get(event) ?? new Set();
    set.add(fn);
    this.listeners.set(event, set);
    return this;
  }
  removeAllListeners() {
    this.listeners.clear();
    return this;
  }
  emit(event: string, ...args: unknown[]) {
    this.emitted.push({ event, args });
    return this;
  }
  /** Simulates an event coming from the server (or the manager). */
  fire(event: string, ...args: unknown[]) {
    if (event === 'connect') this.connected = true;
    if (event === 'disconnect') this.connected = false;
    for (const fn of this.listeners.get(event) ?? []) fn(...args);
  }
}

const sockets: FakeSocket[] = [];
const ioOptions: Record<string, unknown>[] = [];

vi.mock('socket.io-client', () => ({
  io: vi.fn((_url: string, options: Record<string, unknown>) => {
    const socket = new FakeSocket();
    sockets.push(socket);
    ioOptions.push(options);
    return socket;
  }),
}));

let authListener: ((event: string, session: { access_token: string } | null) => void) | null = null;
const unsubscribe = vi.fn();
const refreshSession = vi.fn(async () => ({ data: { session: { access_token: 'new' } } }));
const getSession = vi.fn(async () => ({ data: { session: { access_token: 'tok-1' } } }));

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: {
      getSession,
      refreshSession,
      onAuthStateChange: (cb: typeof authListener) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe } } };
      },
    },
  }),
}));

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));
const api = vi.mocked(privateApi);

function BadgeProbe() {
  const { badges } = useShellBadges();
  return <output data-testid="badges">{JSON.stringify(badges)}</output>;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <ShellBadgesProvider>
    <RealtimeProvider>{children}</RealtimeProvider>
  </ShellBadgesProvider>
);

beforeEach(() => {
  sockets.length = 0;
  ioOptions.length = 0;
  authListener = null;
  api.mockReset();
  api.mockImplementation(async (path: string) => {
    if (path === '/api/private/notifications/unread-count') return { ok: true, data: { count: 7 }, status: 200 };
    if (path === '/api/private/friend-requests/count') return { ok: true, data: { received: 3 }, status: 200 };
    if (path === '/api/private/chat/unread-count') return { ok: true, data: { conversations: 4, messages: 9 }, status: 200 };
    return { ok: false, error: 'unexpected', status: 500 };
  });
  refreshSession.mockClear();
  unsubscribe.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RealtimeProvider', () => {
  it('connects with infinite randomized reconnection and a fresh token on every attempt', async () => {
    render(<BadgeProbe />, { wrapper });
    expect(sockets).toHaveLength(1);
    const options = ioOptions[0];
    expect(options).toMatchObject({
      path: '/socket.io',
      reconnection: true,
      reconnectionAttempts: Infinity,
      randomizationFactor: 0.5,
    });
    expect(sockets[0].connect).toHaveBeenCalled();
    const token = await new Promise((resolve) => (options.auth as (cb: (v: unknown) => void) => void)(resolve));
    expect(token).toEqual({ token: 'tok-1' });
  });

  it('sets the shell badges on badge:update', () => {
    render(<BadgeProbe />, { wrapper });
    act(() => sockets[0].fire('badge:update', { notifications: 5, friendRequests: 1 }));
    expect(JSON.parse(screen.getByTestId('badges').textContent ?? '{}')).toEqual({
      chat: 0,
      friendRequests: 1,
      notifications: 5,
    });
  });

  it('refetches the badges after a reconnect, not on the first connect', async () => {
    render(<BadgeProbe />, { wrapper });
    act(() => sockets[0].fire('connect'));
    expect(api).not.toHaveBeenCalled();
    act(() => sockets[0].fire('disconnect', 'transport close'));
    await act(async () => sockets[0].fire('connect'));
    expect(api).toHaveBeenCalledWith('/api/private/notifications/unread-count');
    expect(api).toHaveBeenCalledWith('/api/private/friend-requests/count');
    expect(JSON.parse(screen.getByTestId('badges').textContent ?? '{}')).toMatchObject({
      notifications: 7,
      friendRequests: 3,
    });
  });

  it('subscribes and unsubscribes handlers', () => {
    const handler = vi.fn();
    const { result } = renderHook(() => useRealtime(), { wrapper });
    let off: () => void = () => {};
    act(() => {
      off = result.current.on('notification:new', handler);
    });
    const payload: NotificationNewPayload = { id: 'n1', type: 'friend_request', collapsed: false };
    act(() => sockets[0].fire('notification:new', payload));
    expect(handler).toHaveBeenCalledWith(payload);
    act(() => off());
    act(() => sockets[0].fire('notification:new', payload));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('useRealtimeEvent follows the component lifecycle', () => {
    const handler = vi.fn();
    const { unmount } = renderHook(() => useRealtimeEvent('presence:update', handler), { wrapper });
    act(() => sockets[0].fire('presence:update', { userId: 'u', online: true }));
    expect(handler).toHaveBeenCalledTimes(1);
    const socket = sockets[0];
    unmount();
    expect(socket.disconnect).toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('sends auth:refresh when Supabase refreshes the token', () => {
    render(<BadgeProbe />, { wrapper });
    act(() => sockets[0].fire('connect'));
    act(() => authListener?.('TOKEN_REFRESHED', { access_token: 'tok-2' }));
    expect(sockets[0].emitted).toContainEqual({ event: 'auth:refresh', args: [{ token: 'tok-2' }] });
  });

  it('on auth:expired refreshes the session and reconnects after the server disconnect', async () => {
    vi.useFakeTimers();
    render(<BadgeProbe />, { wrapper });
    act(() => sockets[0].fire('connect'));
    act(() => sockets[0].fire('auth:expired'));
    expect(refreshSession).toHaveBeenCalledTimes(1);
    sockets[0].connect.mockClear();
    act(() => sockets[0].fire('disconnect', 'io server disconnect'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(sockets[0].connect).toHaveBeenCalledTimes(1);
  });

  it('retries a refused handshake itself (socket.io would give up)', async () => {
    vi.useFakeTimers();
    render(<BadgeProbe />, { wrapper });
    sockets[0].active = false;
    sockets[0].connect.mockClear();
    act(() => sockets[0].fire('connect_error', new Error('unauthorized')));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(refreshSession).toHaveBeenCalled();
    expect(sockets[0].connect).toHaveBeenCalledTimes(1);
  });

  it('outside the provider useRealtime is a no-op', () => {
    const { result } = renderHook(() => useRealtime());
    expect(result.current.connected).toBe(false);
    expect(() => result.current.on('typing', () => {})()).not.toThrow();
  });
});

describe('useLiveNotifications', () => {
  const item = (id: string, isRead = false) => ({ id, isRead }) as NotificationItem;

  it('mergeFreshPage puts the fresh page first and replaces collapsed rows', () => {
    expect(mergeFreshPage([item('b', true), item('a')], [item('b'), item('c')]).map((i) => [i.id, i.isRead])).toEqual([
      ['b', true],
      ['a', false],
      ['c', false],
    ]);
  });

  it('refetches the first page once per burst of notification:new', async () => {
    vi.useFakeTimers();
    api.mockResolvedValue({ ok: true, data: { items: [item('new')], nextCursor: null }, status: 200 });
    const setItems = vi.fn();
    renderHook(() => useLiveNotifications({}, 30, setItems, true, 100), { wrapper });
    for (let i = 0; i < 3; i += 1) {
      act(() => sockets[0].fire('notification:new', { id: `n${i}`, type: 'friend_request', collapsed: false }));
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('/api/private/notifications?limit=30');
    const update = setItems.mock.calls[0][0] as (current: NotificationItem[]) => NotificationItem[];
    expect(update([item('old')]).map((i) => i.id)).toEqual(['new', 'old']);
  });
});

describe('realtime helpers', () => {
  it('resolves the URL', () => {
    expect(realtimeUrl({ realtimeUrl: 'https://rt.example/' })).toBe('https://rt.example');
    expect(realtimeUrl({ apiUrl: 'https://api.rutamigo.com', nodeEnv: 'production' })).toBe('https://api.rutamigo.com');
    expect(realtimeUrl({ apiUrl: 'http://localhost:3001', nodeEnv: 'development' })).toBe('http://localhost:3003');
  });

  it('backs off exponentially with jitter and a cap', () => {
    expect(reconnectDelay(0, () => 0.5)).toBe(1000);
    expect(reconnectDelay(3, () => 0.5)).toBe(8000);
    expect(reconnectDelay(20, () => 0.5)).toBe(30_000);
    expect(reconnectDelay(0, () => 0)).toBe(500);
  });

  it('keeps only valid badge counters', () => {
    expect(badgePatch({ notifications: 2, friendRequests: -1, chat: Number.NaN })).toEqual({ notifications: 2 });
  });
});

describe('chat over realtime', () => {
  const badges = () => JSON.parse(screen.getByTestId('badges').textContent ?? '{}');

  it('sets the Chat tab from badge:update { chat }', () => {
    render(<BadgeProbe />, { wrapper });
    act(() => sockets[0].fire('badge:update', { chat: 6 }));
    expect(badges()).toMatchObject({ chat: 6 });
  });

  it('refetches chat/unread-count after a reconnect', async () => {
    render(<BadgeProbe />, { wrapper });
    act(() => sockets[0].fire('connect'));
    act(() => sockets[0].fire('disconnect', 'transport close'));
    await act(async () => sockets[0].fire('connect'));
    expect(api).toHaveBeenCalledWith('/api/private/chat/unread-count');
    expect(badges()).toMatchObject({ chat: 4 });
  });

  it('ChatBadgeSync reads the count on mount and on window focus', async () => {
    render(
      <ShellBadgesProvider>
        <ChatBadgeSync />
        <BadgeProbe />
      </ShellBadgesProvider>
    );
    await act(async () => {});
    expect(badges()).toMatchObject({ chat: 4 });
    api.mockClear();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api).toHaveBeenCalledWith('/api/private/chat/unread-count');
  });

  it('forwards message:reaction and conversation:activity to subscribers', () => {
    const reaction = vi.fn();
    const activity = vi.fn();
    renderHook(
      () => {
        useRealtimeEvent('message:reaction', reaction);
        useRealtimeEvent('conversation:activity', activity);
      },
      { wrapper }
    );
    const reactionPayload = { conversationId: 'c', kind: 'group', messageId: '1', reactions: [], actorId: 'u', emoji: '👍', added: true };
    const activityPayload = { conversationId: 'c', kind: 'dm', lastMessageId: '2', lastMessageAt: '2026-11-28T10:00:00.000Z', preview: null };
    act(() => sockets[0].fire('message:reaction', reactionPayload));
    act(() => sockets[0].fire('conversation:activity', activityPayload));
    expect(reaction).toHaveBeenCalledWith(reactionPayload);
    expect(activity).toHaveBeenCalledWith(activityPayload);
  });

  it('tracks friends online from presence snapshot and updates, cleared on disconnect', () => {
    const { result } = renderHook(() => usePresence('friend-1'), { wrapper });
    expect(result.current).toBe(false);
    act(() => sockets[0].fire('connect'));
    act(() => sockets[0].fire('presence:snapshot', { online: ['friend-1'] }));
    expect(result.current).toBe(true);
    act(() => sockets[0].fire('presence:update', { userId: 'friend-1', online: false }));
    expect(result.current).toBe(false);
    act(() => sockets[0].fire('presence:update', { userId: 'friend-1', online: true }));
    expect(result.current).toBe(true);
    act(() => sockets[0].fire('disconnect', 'transport close'));
    expect(result.current).toBe(false);
  });

  it('PresenceStore only notifies on real changes', () => {
    const store = new PresenceStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.set('a', true);
    store.set('a', true);
    store.clear();
    store.clear();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
