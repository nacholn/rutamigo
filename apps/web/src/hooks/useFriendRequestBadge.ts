'use client';

import { useCallback, useEffect } from 'react';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { privateApi } from '@/lib/api';

/**
 * Returns a callback that reads GET /api/private/friend-requests/count and puts the received
 * count in the shell badge (Profile tab, Contacts link, Requests tab). On failure the badge
 * keeps its last value.
 */
export function useRefreshFriendRequestBadge(): () => Promise<void> {
  const { setBadges } = useShellBadges();
  return useCallback(async () => {
    const res = await privateApi<{ received: number }>('/api/private/friend-requests/count');
    if (res.ok && typeof res.data?.received === 'number') setBadges({ friendRequests: res.data.received });
  }, [setBadges]);
}

/**
 * Keeps the friend-request badge fresh: on mount and whenever the window regains focus.
 * No polling interval: the realtime block will push changes instead.
 */
export function useFriendRequestBadgeSync(): void {
  const refresh = useRefreshFriendRequestBadge();
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);
}

/** Mount once inside ShellBadgesProvider (PrivateShell does). */
export function FriendRequestBadgeSync(): null {
  useFriendRequestBadgeSync();
  return null;
}
