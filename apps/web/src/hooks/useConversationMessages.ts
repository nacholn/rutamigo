'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ChatMessage, ReactionSummary } from '@rutamigo/config';
import { useRealtime, useRealtimeEvent } from '@/contexts/RealtimeContext';
import { fetchMessages } from '@/lib/chat-api';
import { INITIAL_MESSAGES_STATE, lastMessageId, messagesReducer, type MessagesState } from '@/lib/chat';

/** Catch-up stops after this many `after` pages and reloads the newest page instead. */
export const CATCH_UP_MAX_PAGES = 10;

export interface ConversationMessages extends MessagesState {
  loadOlder: () => void;
  /** Fetches `after=<last id>` until `hasMore` is false (reconnect, focus, room joined). */
  catchUp: () => Promise<void>;
  reload: () => void;
  /** My own POST / PATCH answers. */
  upsert: (items: ChatMessage[]) => void;
  markDeleted: (messageId: string) => void;
  setReactions: (messageId: string, reactions: ReactionSummary[]) => void;
  /** The realtime room accepted us (live events flow). */
  joined: boolean;
}

/**
 * The messages of one conversation as a small state machine (lib/chat `messagesReducer`):
 * initial newest page → older pages on scroll-up (`before`) → catch-up (`after`) after
 * (re)joining the realtime room and on window focus → live message:new / edited / deleted /
 * reaction. Everything is inserted by id and deduplicated, so a live `new` that arrives after a
 * catch-up page (or the echo of my own POST) never shows twice. Joins `conversation:<id>` while
 * mounted and leaves on unmount.
 */
export function useConversationMessages(conversationId: string, myId: string | null): ConversationMessages {
  const [state, dispatch] = useReducer(messagesReducer, INITIAL_MESSAGES_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** Bumped per conversation / reload: answers for an older one are dropped. */
  const generation = useRef(0);
  const catching = useRef<Promise<void> | null>(null);
  const catchAgain = useRef(false);
  const { connected, getSocket } = useRealtime();
  const joinedRef = useRef(false);
  const [joined, setJoined] = useState(false);

  const loadInitial = useCallback(() => {
    const gen = ++generation.current;
    dispatch({ type: 'reset' });
    void fetchMessages(conversationId).then((res) => {
      if (gen !== generation.current) return;
      if (res.ok && Array.isArray(res.data?.items)) dispatch({ type: 'initial', items: res.data.items, hasMore: res.data.hasMore });
      else dispatch({ type: 'initialError' });
    });
  }, [conversationId]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadOlder = useCallback(() => {
    const current = stateRef.current;
    const first = current.items[0]?.id;
    if (current.status !== 'ready' || !current.hasOlder || current.loadingOlder || !first) return;
    const gen = generation.current;
    dispatch({ type: 'olderStart' });
    void fetchMessages(conversationId, { before: first }).then((res) => {
      if (gen !== generation.current) return;
      if (res.ok && Array.isArray(res.data?.items)) dispatch({ type: 'older', items: res.data.items, hasMore: res.data.hasMore });
      else dispatch({ type: 'olderError' });
    });
  }, [conversationId]);

  const runCatchUp = useCallback(async () => {
    const gen = generation.current;
    if (stateRef.current.status !== 'ready') return;
    let after = lastMessageId(stateRef.current.items);
    if (!after) {
      // Empty thread: the newest page is the whole catch-up.
      const res = await fetchMessages(conversationId);
      if (gen === generation.current && res.ok) dispatch({ type: 'upsert', items: res.data.items });
      return;
    }
    for (let page = 0; page < CATCH_UP_MAX_PAGES; page += 1) {
      const res = await fetchMessages(conversationId, { after });
      if (gen !== generation.current || !res.ok || !Array.isArray(res.data?.items)) return;
      dispatch({ type: 'upsert', items: res.data.items });
      const last = lastMessageId(res.data.items);
      if (!res.data.hasMore || !last) return;
      after = last;
    }
    // Far behind: start again from the newest page rather than replaying everything.
    if (gen === generation.current) loadInitial();
  }, [conversationId, loadInitial]);

  /** One catch-up at a time; a request while one runs schedules exactly one more. */
  const catchUp = useCallback(async () => {
    if (catching.current) {
      catchAgain.current = true;
      return catching.current;
    }
    const run = (async () => {
      do {
        catchAgain.current = false;
        await runCatchUp();
      } while (catchAgain.current);
    })();
    catching.current = run;
    try {
      await run;
    } finally {
      catching.current = null;
    }
  }, [runCatchUp]);

  // Realtime room: join on every (re)connect, then catch up whatever happened before the join.
  useEffect(() => {
    if (!connected) {
      joinedRef.current = false;
      setJoined(false);
      return;
    }
    const socket = getSocket();
    if (!socket) return;
    let active = true;
    socket.emit('conversation:join', { conversationId }, (ack) => {
      if (!active) return;
      joinedRef.current = Boolean(ack?.ok);
      setJoined(Boolean(ack?.ok));
      if (ack?.ok) void catchUp();
    });
    return () => {
      active = false;
      joinedRef.current = false;
      setJoined(false);
      socket.emit('conversation:leave', { conversationId });
    };
  }, [connected, getSocket, conversationId, catchUp]);

  // Joined before the first page answered: that page may predate the join, so catch up once.
  useEffect(() => {
    if (state.status === 'ready' && joinedRef.current) void catchUp();
  }, [state.status, catchUp]);

  // Fallback when realtime is down or a tab slept: catch up on focus.
  useEffect(() => {
    const onFocus = () => void catchUp();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [catchUp]);

  useRealtimeEvent('message:new', (payload) => {
    if (payload?.conversationId === conversationId && payload.message) dispatch({ type: 'upsert', items: [payload.message] });
  });
  useRealtimeEvent('message:edited', (payload) => {
    if (payload?.conversationId === conversationId && payload.message) dispatch({ type: 'upsert', items: [payload.message] });
  });
  useRealtimeEvent('message:deleted', (payload) => {
    if (payload?.conversationId === conversationId) dispatch({ type: 'deleted', messageId: payload.messageId });
  });
  useRealtimeEvent('message:reaction', (payload) => {
    if (payload?.conversationId === conversationId && Array.isArray(payload.reactions)) {
      dispatch({ type: 'reaction', payload, myId });
    }
  });

  const upsert = useCallback((items: ChatMessage[]) => dispatch({ type: 'upsert', items }), []);
  const markDeleted = useCallback((messageId: string) => dispatch({ type: 'deleted', messageId }), []);
  const setReactions = useCallback(
    (messageId: string, reactions: ReactionSummary[]) => dispatch({ type: 'reactions', messageId, reactions }),
    []
  );

  return {
    ...state,
    loadOlder,
    catchUp,
    reload: loadInitial,
    upsert,
    markDeleted,
    setReactions,
    joined,
  };
}
