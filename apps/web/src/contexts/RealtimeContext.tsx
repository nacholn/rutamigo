'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  REALTIME_PATH,
  type ClientToServerEvents,
  type ServerEventName,
  type ServerToClientEvents,
} from '@rutamigo/config';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useRefreshChatBadge } from '@/hooks/useChatBadge';
import { useRefreshFriendRequestBadge } from '@/hooks/useFriendRequestBadge';
import { useRefreshNotificationBadge } from '@/hooks/useNotificationBadge';
import { PresenceStore, badgePatch, realtimeUrl, reconnectDelay } from '@/lib/realtime';
import { getSupabase } from '@/lib/supabase';

type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type Handler<E extends ServerEventName> = ServerToClientEvents[E];

/** Every server event the provider forwards to subscribers. */
const SERVER_EVENTS: readonly ServerEventName[] = [
  'notification:new',
  'badge:update',
  'message:new',
  'message:edited',
  'message:deleted',
  'message:reaction',
  'conversation:activity',
  'typing',
  'presence:snapshot',
  'presence:update',
  'auth:expired',
];

interface RealtimeValue {
  connected: boolean;
  /** Subscribes to a server event; returns the unsubscribe function. */
  on<E extends ServerEventName>(event: E, handler: Handler<E>): () => void;
  /** Called after a reconnect (not the first connect): refetch whatever may be stale. */
  onReconnect(handler: () => void): () => void;
  /** The live socket, for the chat block's client → server events (join, typing). */
  getSocket(): RealtimeSocket | null;
  /** Friends online right now (presence:snapshot / presence:update); read it with usePresence. */
  presence: PresenceStore;
}

const NOOP: RealtimeValue = {
  connected: false,
  on: () => () => {},
  onReconnect: () => () => {},
  getSocket: () => null,
  presence: new PresenceStore(),
};

const RealtimeContext = createContext<RealtimeValue | null>(null);

/**
 * One Socket.IO connection per signed-in tab (mounted inside the private shell, under
 * ShellBadgesProvider). Fixes Bicicita's client: reconnects forever with randomized backoff,
 * sends a fresh Supabase token on every (re)connect, pushes refreshed tokens (`auth:refresh`),
 * catches up badges after a reconnect, and every payload is typed.
 * The window-focus badge refresh (NotificationBadgeSync, FriendRequestBadgeSync, ChatBadgeSync)
 * stays as a fallback. Friends' presence lives in a small external store (usePresence).
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { setBadges } = useShellBadges();
  const refreshNotifications = useRefreshNotificationBadge();
  const refreshFriendRequests = useRefreshFriendRequestBadge();
  const refreshChat = useRefreshChatBadge();
  const [presence] = useState(() => new PresenceStore());
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<RealtimeSocket | null>(null);
  const handlers = useRef(new Map<ServerEventName, Set<(...args: unknown[]) => void>>());
  const reconnectHandlers = useRef(new Set<() => void>());

  // Latest callbacks without re-creating the socket.
  const latest = useRef({ setBadges, refreshNotifications, refreshFriendRequests, refreshChat });
  latest.current = { setBadges, refreshNotifications, refreshFriendRequests, refreshChat };

  useEffect(() => {
    let auth: ReturnType<typeof getSupabase>['auth'];
    try {
      auth = getSupabase().auth;
    } catch (error) {
      console.error('[Realtime] Supabase is not configured:', error);
      return;
    }

    let disposed = false;
    let everConnected = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const socket: RealtimeSocket = io(realtimeUrl(), {
      path: REALTIME_PATH,
      autoConnect: false,
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30_000,
      randomizationFactor: 0.5,
      // Called on every (re)connect: always the current token (supabase-js refreshes it).
      auth: (cb) => {
        auth
          .getSession()
          .then(({ data }) => cb({ token: data.session?.access_token ?? '' }))
          .catch(() => cb({ token: '' }));
      },
    });
    socketRef.current = socket;

    /** Manual retry for cases socket.io does not retry itself (middleware rejection, server kick). */
    const scheduleRetry = (refreshFirst: boolean) => {
      if (disposed || retryTimer) return;
      const delay = reconnectDelay(attempt);
      attempt += 1;
      retryTimer = setTimeout(async () => {
        retryTimer = null;
        if (disposed) return;
        if (refreshFirst) await auth.refreshSession().catch(() => null);
        const { data } = await auth.getSession().catch(() => ({ data: { session: null } }));
        if (!disposed && data.session && !socket.connected) socket.connect();
      }, delay);
    };

    const dispatch = (event: ServerEventName, args: unknown[]) => {
      for (const handler of handlers.current.get(event) ?? []) {
        try {
          handler(...args);
        } catch (error) {
          console.error(`[Realtime] ${event} handler failed:`, error);
        }
      }
    };
    for (const event of SERVER_EVENTS) {
      // The typed socket cannot name a union of events in one call; payloads are typed per event.
      (socket.on as (e: string, h: (...args: unknown[]) => void) => void)(event, (...args) => dispatch(event, args));
    }

    socket.on('connect', () => {
      attempt = 0;
      setConnected(true);
      if (everConnected) {
        // Catch-up: anything may have changed while we were offline.
        void latest.current.refreshNotifications();
        void latest.current.refreshFriendRequests();
        void latest.current.refreshChat();
        for (const handler of reconnectHandlers.current) handler();
      }
      everConnected = true;
    });
    socket.on('disconnect', (reason) => {
      setConnected(false);
      // Presence is only known while connected; the next connect brings a fresh snapshot.
      presence.clear();
      // The server only disconnects on purpose when the token expired or was refused.
      if (reason === 'io server disconnect') scheduleRetry(true);
    });
    socket.on('connect_error', (error) => {
      setConnected(false);
      // socket.active = socket.io keeps retrying itself (network errors). A middleware rejection
      // stops it: retry ourselves, with a refreshed token when it was refused.
      if (socket.active) return;
      if (error.message === 'blocked') return; // AuthContext signs the account out on its next call.
      scheduleRetry(error.message === 'unauthorized');
    });
    socket.on('badge:update', (payload) => latest.current.setBadges(badgePatch(payload)));
    socket.on('presence:snapshot', (payload) => presence.reset(Array.isArray(payload?.online) ? payload.online : []));
    socket.on('presence:update', (payload) => {
      if (payload && typeof payload.userId === 'string') presence.set(payload.userId, payload.online === true);
    });
    socket.on('auth:expired', () => {
      void auth.refreshSession().catch(() => null);
    });

    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        socket.disconnect();
        return;
      }
      if (event === 'TOKEN_REFRESHED' && socket.connected) {
        socket.emit('auth:refresh', { token: session.access_token });
      }
    });

    socket.connect();

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      subscription.unsubscribe();
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      presence.clear();
      setConnected(false);
    };
  }, [presence]);

  const on = useCallback(<E extends ServerEventName>(event: E, handler: Handler<E>) => {
    const set = handlers.current.get(event) ?? new Set();
    const fn = handler as (...args: unknown[]) => void;
    set.add(fn);
    handlers.current.set(event, set);
    return () => {
      set.delete(fn);
    };
  }, []);

  const onReconnect = useCallback((handler: () => void) => {
    reconnectHandlers.current.add(handler);
    return () => {
      reconnectHandlers.current.delete(handler);
    };
  }, []);

  const getSocket = useCallback(() => socketRef.current, []);

  const value = useMemo(
    () => ({ connected, on, onReconnect, getSocket, presence }),
    [connected, on, onReconnect, getSocket, presence]
  );
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

/** The realtime connection. Outside the provider (public pages, tests) it does nothing. */
export function useRealtime(): RealtimeValue {
  return useContext(RealtimeContext) ?? NOOP;
}

/** Subscribes `handler` to a server event for the component's lifetime (latest handler wins). */
export function useRealtimeEvent<E extends ServerEventName>(event: E, handler: Handler<E>): void {
  const { on } = useRealtime();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const forward = ((...args: unknown[]) => (ref.current as (...a: unknown[]) => void)(...args)) as Handler<E>;
    return on(event, forward);
  }, [on, event]);
}
