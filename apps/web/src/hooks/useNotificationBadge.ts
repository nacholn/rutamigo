'use client';

import { useCallback, useEffect } from 'react';
import type { NotificationUnreadCount } from '@rutamigo/config';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { privateApi } from '@/lib/api';

/**
 * Returns a callback that reads GET /api/private/notifications/unread-count (every unread one,
 * not just a loaded page) and puts it on the header bell. On failure the badge keeps its value.
 */
export function useRefreshNotificationBadge(): () => Promise<void> {
  const { setBadges } = useShellBadges();
  return useCallback(async () => {
    const res = await privateApi<NotificationUnreadCount>('/api/private/notifications/unread-count');
    if (res.ok && typeof res.data?.count === 'number') setBadges({ notifications: res.data.count });
  }, [setBadges]);
}

/**
 * Keeps the bell fresh: on mount and whenever the window regains focus. No polling interval:
 * the realtime block will push changes. Mutations set it from their `unreadCount`.
 */
export function useNotificationBadgeSync(): void {
  const refresh = useRefreshNotificationBadge();
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);
}

/** Mount once inside ShellBadgesProvider (PrivateShell does). */
export function NotificationBadgeSync(): null {
  useNotificationBadgeSync();
  return null;
}
