'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';

/** At most one `typing: true` per this interval while the person keeps typing. */
export const TYPING_THROTTLE_MS = 2000;
/** `typing: false` after this long without a keystroke. */
export const TYPING_IDLE_MS = 3000;
/** Someone else's indicator disappears after this long without news (a lost `false`). */
export const TYPING_EXPIRY_MS = 6000;

/**
 * "Escribiendo…" both ways (Bicicita never listened to it). `notifyTyping()` on every keystroke
 * emits `typing { isTyping: true }` throttled, and `false` after TYPING_IDLE_MS of silence or on
 * `stop()` (send, unmount). `typingUserIds` = other members typing in this conversation now.
 */
export function useTyping(conversationId: string, myId: string | null) {
  const { getSocket } = useRealtime();
  const lastSent = useRef(0);
  const typing = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [typingUserIds, setTypingUserIds] = useState<string[]>([]);
  const expiry = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const emit = useCallback(
    (isTyping: boolean) => {
      getSocket()?.emit('typing', { conversationId, isTyping });
    },
    [getSocket, conversationId]
  );

  const stop = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
    if (typing.current) emit(false);
    typing.current = false;
    lastSent.current = 0;
  }, [emit]);

  const notifyTyping = useCallback(() => {
    const now = Date.now();
    if (!typing.current || now - lastSent.current >= TYPING_THROTTLE_MS) {
      emit(true);
      typing.current = true;
      lastSent.current = now;
    }
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(stop, TYPING_IDLE_MS);
  }, [emit, stop]);

  useEffect(() => stop, [stop]);

  const drop = useCallback((userId: string) => {
    const timer = expiry.current.get(userId);
    if (timer) clearTimeout(timer);
    expiry.current.delete(userId);
    setTypingUserIds((ids) => (ids.includes(userId) ? ids.filter((id) => id !== userId) : ids));
  }, []);

  useRealtimeEvent('typing', (payload) => {
    if (!payload || payload.conversationId !== conversationId || !payload.userId || payload.userId === myId) return;
    if (!payload.isTyping) {
      drop(payload.userId);
      return;
    }
    const previous = expiry.current.get(payload.userId);
    if (previous) clearTimeout(previous);
    expiry.current.set(
      payload.userId,
      setTimeout(() => drop(payload.userId), TYPING_EXPIRY_MS)
    );
    setTypingUserIds((ids) => (ids.includes(payload.userId) ? ids : [...ids, payload.userId]));
  });

  /** A message from someone ends their indicator right away. */
  const clearUser = drop;

  useEffect(() => {
    const timers = expiry.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  return { notifyTyping, stop, typingUserIds, clearUser };
}
