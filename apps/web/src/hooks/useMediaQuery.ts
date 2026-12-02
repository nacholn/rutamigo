'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Tailwind's `lg` (64rem): the chat switches to two panes. */
export const DESKTOP_QUERY = '(min-width: 64rem)';

/** Whether a media query matches now, live. False on the server and on the first hydration pass. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener?.('change', onChange);
      return () => list.removeEventListener?.('change', onChange);
    },
    [query]
  );
  const read = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  return useSyncExternalStore(subscribe, read, () => false);
}
