'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useRealtime } from '@/contexts/RealtimeContext';

/** Whether a friend is online now (realtime presence). False when unknown or offline. */
export function usePresence(userId: string | null | undefined): boolean {
  const { presence } = useRealtime();
  const read = useCallback(() => (userId ? presence.isOnline(userId) : false), [presence, userId]);
  return useSyncExternalStore(presence.subscribe, read, () => false);
}
