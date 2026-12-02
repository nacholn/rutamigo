'use client';

import { useCallback } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { isConversationKind, type ConversationKind } from '@rutamigo/config';
import { ChatList } from '@/components/chat/ChatList';
import { PickConversation, useChatTwoPane } from '@/components/chat/ChatPanes';
import { ChatResolver } from '@/components/chat/ChatResolver';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { readChatTarget } from '@/lib/chat';

/**
 * /private/chat: the list (`?kind=` filter) or, with `?user=|group=|meetup=`, the resolver. In the
 * desktop two-pane layout the list lives in the left pane, so this page is the empty right one.
 */
export function ChatView() {
  const twoPane = useChatTwoPane();
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useGuardedRouter();
  const target = readChatTarget(params);
  const rawKind = params.get('kind');
  const kind: ConversationKind | null = isConversationKind(rawKind) ? rawKind : null;

  const setKind = useCallback(
    (next: ConversationKind | null) => {
      const search = new URLSearchParams(params.toString());
      if (next) search.set('kind', next);
      else search.delete('kind');
      const query = search.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, pathname, router]
  );

  if (target) return <ChatResolver target={target} />;
  if (twoPane) return <PickConversation />;
  return <ChatList kind={kind} onKindChange={setKind} />;
}
