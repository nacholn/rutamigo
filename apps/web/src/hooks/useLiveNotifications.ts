'use client';

import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { NotificationItem } from '@rutamigo/config';
import { useRealtime } from '@/contexts/RealtimeContext';
import { fetchCursorPage, type ListQueryParams } from './usePagedList';

/**
 * The fresh first page on top, then the loaded rows it does not contain. A collapsed row comes
 * back with the same id: the fresh copy replaces the old one.
 */
export function mergeFreshPage<T extends { id: string }>(fresh: readonly T[], current: readonly T[]): T[] {
  const ids = new Set(fresh.map((item) => item.id));
  return [...fresh, ...current.filter((item) => !ids.has(item.id))];
}

/**
 * Keeps an open notifications list live: on `notification:new` (debounced, a burst = one
 * request) and after a reconnect it refetches the first page and merges it in, without
 * resetting the scroll or showing a skeleton.
 */
export function useLiveNotifications(
  params: ListQueryParams,
  pageSize: number,
  setItems: Dispatch<SetStateAction<NotificationItem[]>>,
  ready: boolean,
  debounceMs = 300
): void {
  const { on, onReconnect } = useRealtime();
  const latest = useRef({ params, pageSize, setItems, ready });
  latest.current = { params, pageSize, setItems, ready };

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(async () => {
        timer = null;
        const { params: p, pageSize: size, ready: isReady } = latest.current;
        if (!isReady) return;
        const res = await fetchCursorPage<NotificationItem>('/api/private/notifications', p, null, size);
        if (disposed || !res.ok) return;
        latest.current.setItems((current) => mergeFreshPage(res.data.items, current));
      }, debounceMs);
    };
    const offNew = on('notification:new', refresh);
    const offReconnect = onReconnect(refresh);
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      offNew();
      offReconnect();
    };
  }, [on, onReconnect, debounceMs]);
}
