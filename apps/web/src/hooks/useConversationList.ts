'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { CONVERSATIONS_DEFAULT_LIMIT, type ConversationKind, type ConversationSummary } from '@rutamigo/config';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';
import { fetchCursorPage, usePagedList, type PagedList } from '@/hooks/usePagedList';
import { applyActivity, matchesKind } from '@/lib/chat';

/** Unknown conversations in a burst of activity → one refetch of the first page. */
export const LIST_REFRESH_DEBOUNCE_MS = 300;

/**
 * Fresh first page on top of what is loaded: rows of the fresh page replace their old copies
 * and go first (in the server's order); the rest keep their place below.
 */
export function mergeFreshConversations(
  current: readonly ConversationSummary[],
  fresh: readonly ConversationSummary[]
): ConversationSummary[] {
  const ids = new Set(fresh.map((c) => c.id));
  return [...fresh, ...current.filter((c) => !ids.has(c.id))];
}

/**
 * GET /conversations (keyset, infinite scroll) kept live: `conversation:activity` moves the row
 * to the top and updates its preview and unread count (lib/chat `applyActivity`); a conversation
 * that is not loaded yet (first message of a new DM, a group I just joined) and every reconnect
 * refetch the first page and merge it without a skeleton.
 */
export function useConversationList(kind: ConversationKind | null, myId: string | null): PagedList<ConversationSummary> {
  const params = useMemo(() => (kind ? { kind } : {}), [kind]);
  const list = usePagedList<ConversationSummary>('/api/private/conversations', params, {
    pageSize: CONVERSATIONS_DEFAULT_LIMIT,
  });
  const { setItems } = list;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { onReconnect } = useRealtime();

  const refreshTop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void fetchCursorPage<ConversationSummary>('/api/private/conversations', params, null, CONVERSATIONS_DEFAULT_LIMIT).then(
        (res) => {
          if (res.ok) setItems((current) => mergeFreshConversations(current, res.data.items));
        }
      );
    }, LIST_REFRESH_DEBOUNCE_MS);
  }, [params, setItems]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const itemsRef = useRef(list.items);
  itemsRef.current = list.items;
  const readyRef = useRef(false);
  readyRef.current = list.status === 'ready';

  useRealtimeEvent('conversation:activity', (payload) => {
    // While the first page loads, its answer already includes this activity.
    if (!readyRef.current || !payload?.conversationId || !matchesKind(payload, kind)) return;
    const next = applyActivity(itemsRef.current, payload, { myId });
    if (next === null) refreshTop();
    else {
      itemsRef.current = next;
      setItems(next);
    }
  });

  useEffect(() => onReconnect(refreshTop), [onReconnect, refreshTop]);

  return list;
}
