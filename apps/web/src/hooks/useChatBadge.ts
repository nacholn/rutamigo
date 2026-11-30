'use client';

import { useCallback, useEffect } from 'react';
import type { ChatUnreadCount } from '@rutamigo/config';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { privateApi } from '@/lib/api';

/**
 * Returns a callback that reads GET /api/private/chat/unread-count and puts the number of
 * conversations with unread messages (muted ones excluded) on the Chat tab. On failure the
 * badge keeps its last value. badge:update { chat } and POST …/read keep it live in between.
 */
export function useRefreshChatBadge(): () => Promise<void> {
  const { setBadges } = useShellBadges();
  return useCallback(async () => {
    const res = await privateApi<ChatUnreadCount>('/api/private/chat/unread-count');
    if (res.ok && typeof res.data?.conversations === 'number') setBadges({ chat: res.data.conversations });
  }, [setBadges]);
}

/** Keeps the Chat tab badge fresh: on mount and whenever the window regains focus. */
export function useChatBadgeSync(): void {
  const refresh = useRefreshChatBadge();
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);
}

/** Mount once inside ShellBadgesProvider (PrivateShell does). */
export function ChatBadgeSync(): null {
  useChatBadgeSync();
  return null;
}
