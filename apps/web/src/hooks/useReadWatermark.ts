'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChatReadResult } from '@rutamigo/config';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { isNewerId } from '@/lib/chat';
import { markRead } from '@/lib/chat-api';

/** Waits this long after the last change before POSTing (a burst of messages = one call). */
export const READ_DEBOUNCE_MS = 300;

/** Whether the tab is visible (document.visibilityState). */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

/**
 * Moves my read watermark (POST …/read { messageId }) to the newest message while the thread is
 * visible and scrolled to the bottom, and again when new messages arrive in that state. Only ever
 * forwards (the backend uses GREATEST too). Puts the answer's `chat.conversations` on the Chat tab.
 */
export function useReadWatermark({
  conversationId,
  lastId,
  initialReadId,
  active,
  onRead,
}: {
  conversationId: string;
  /** Newest confirmed message id. */
  lastId: string | null;
  /** membership.lastReadMessageId from the detail. */
  initialReadId: string | null;
  /** Visible and at the bottom. */
  active: boolean;
  onRead?: (result: ChatReadResult) => void;
}): void {
  const { setBadges } = useShellBadges();
  const visible = usePageVisible();
  const sent = useRef<string | null>(initialReadId);
  const latest = useRef({ setBadges, onRead });
  latest.current = { setBadges, onRead };

  useEffect(() => {
    sent.current = initialReadId;
  }, [conversationId, initialReadId]);

  useEffect(() => {
    if (!active || !visible || !lastId || !isNewerId(lastId, sent.current)) return;
    const timer = setTimeout(() => {
      if (!isNewerId(lastId, sent.current)) return;
      const previous = sent.current;
      sent.current = lastId;
      void markRead(conversationId, lastId).then((res) => {
        if (!res.ok) {
          // Let a later change retry.
          if (sent.current === lastId) sent.current = previous;
          return;
        }
        if (typeof res.data?.chat?.conversations === 'number') latest.current.setBadges({ chat: res.data.chat.conversations });
        latest.current.onRead?.(res.data);
      });
    }, READ_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [active, visible, lastId, conversationId]);
}
