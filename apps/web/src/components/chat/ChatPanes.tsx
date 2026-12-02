'use client';

import { Suspense, createContext, useContext, useState, type ReactNode } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { MessagesSquare } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { isConversationKind, type ConversationKind } from '@rutamigo/config';
import { useImmersiveShell } from '@/components/layout/ShellSlots';
import { DESKTOP_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { ChatList } from './ChatList';

const TwoPaneContext = createContext(false);

/** Inside the desktop two-pane chat (the list is beside the thread). */
export const useChatTwoPane = () => useContext(TwoPaneContext);

/** The open conversation id from /…/private/chat/{id}. */
export function activeConversationId(pathname: string | null): string | null {
  const match = pathname?.match(/\/private\/chat\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]!) : null;
}

function ListPane() {
  const params = useSearchParams();
  const pathname = usePathname();
  const raw = params.get('kind');
  const [kind, setKind] = useState<ConversationKind | null>(isConversationKind(raw) ? raw : null);
  return (
    <aside className="flex w-[22.5rem] shrink-0 flex-col border-r border-border bg-card" data-testid="chat-list-pane">
      <ChatList kind={kind} onKindChange={setKind} compact activeId={activeConversationId(pathname)} />
    </aside>
  );
}

/** Owns the viewport under the header while mounted (two panes shown). */
function ImmersiveMarker(): null {
  useImmersiveShell();
  return null;
}

/**
 * The chat section layout (CHAT_UX.md, "Layout"). Phones: each page full screen, as before.
 * From `lg`: the list in a fixed left pane (it stays mounted while threads change) and the
 * thread or an empty "pick a conversation" panel on the right. The children keep the same
 * position in the tree in both modes, so switching never remounts a thread.
 */
export function ChatPanes({ children }: { children: ReactNode }) {
  const twoPane = useMediaQuery(DESKTOP_QUERY);
  return (
    <TwoPaneContext.Provider value={twoPane}>
      {twoPane && <ImmersiveMarker />}
      <div className={twoPane ? 'fixed inset-x-0 top-header bottom-0 z-subheader flex bg-background' : 'contents'}>
        {twoPane && (
          <Suspense fallback={<div className="w-[22.5rem] shrink-0 border-r border-border" />}>
            <ListPane />
          </Suspense>
        )}
        <div className={twoPane ? 'relative flex min-w-0 flex-1 flex-col' : 'contents'}>{children}</div>
      </div>
    </TwoPaneContext.Provider>
  );
}

/** The right pane before a conversation is chosen. */
export function PickConversation() {
  const t = useTranslations('chat.thread');
  return (
    <div className="ra-chat-wallpaper relative flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center" data-testid="pick-conversation">
      <span className="inline-flex size-16 items-center justify-center rounded-2xl bg-primary-soft text-primary">
        <MessagesSquare className="size-8" aria-hidden="true" />
      </span>
      <h2 className="font-heading text-xl font-extrabold">{t('pickConversation')}</h2>
      <p className="max-w-sm text-muted-foreground">{t('pickConversationBody')}</p>
    </div>
  );
}
