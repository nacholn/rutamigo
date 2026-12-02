'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { MessageCircle, Search, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { CONVERSATION_KINDS, type ConversationKind, type ConversationSummary } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { IconButton } from '@/components/ui/IconButton';
import { ListEmptyState, ListErrorState, ListSkeleton, LoadMoreButton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useRefreshChatBadge } from '@/hooks/useChatBadge';
import { useConversationList } from '@/hooks/useConversationList';
import { useInView } from '@/hooks/useInView';
import { MUTE_FOREVER, conversationTitle, matchesSearch } from '@/lib/chat';
import { markRead, setMute } from '@/lib/chat-api';
import { browserTimeZone } from '@/lib/meetups';
import { ConversationRow } from './ConversationRow';

const FILTERS: readonly (ConversationKind | null)[] = [null, ...CONVERSATION_KINDS];

/**
 * The conversation list (CHAT_UX.md, "Lista"): search (local, over the loaded rows), filter chips
 * (All · Friends · Groups · Meetups) and the live list as one dense surface with infinite scroll.
 * Rows mark read / mute with a swipe or their menu. `kind` comes from the URL (`?kind=dm`).
 * `compact`: the left pane of the desktop two-pane layout (small heading, active row).
 */
export function ChatList({
  kind,
  onKindChange,
  compact = false,
  activeId = null,
}: {
  kind: ConversationKind | null;
  onKindChange: (kind: ConversationKind | null) => void;
  compact?: boolean;
  activeId?: string | null;
}) {
  const t = useTranslations('chat');
  const lists = useTranslations('lists');
  const locale = useLocale();
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const list = useConversationList(kind, myId);
  const refreshBadge = useRefreshChatBadge();
  const timeZone = useMemo(browserTimeZone, []);
  const [query, setQuery] = useState('');
  const [sentinelRef, inView] = useInView({ rootMargin: '0px 0px 400px 0px' });
  const searching = query.trim().length > 0;
  const canLoad = list.hasMore && !list.loadingMore && !list.loadMoreError && !searching;
  const { loadMore, setItems } = list;
  useEffect(() => {
    if (inView && canLoad) loadMore();
  }, [inView, canLoad, loadMore]);

  const unknown = t('list.unknown');
  const shown = useMemo(
    () => (searching ? list.items.filter((c) => matchesSearch(conversationTitle(c, unknown), query)) : list.items),
    [list.items, query, searching, unknown]
  );

  const patch = (id: string, change: Partial<ConversationSummary>) =>
    setItems((items) => items.map((c) => (c.id === id ? { ...c, ...change } : c)));

  const toggleMute = async (conversation: ConversationSummary) => {
    const res = await setMute(conversation.id, conversation.isMuted ? null : MUTE_FOREVER);
    if (!res.ok) {
      toast.error(t('mute.error'));
      return;
    }
    patch(conversation.id, { isMuted: res.data.isMuted, mutedUntil: res.data.mutedUntil });
    toast.success(res.data.isMuted ? t('mute.saved') : t('mute.unmuted'));
    void refreshBadge();
  };

  const markAllRead = async (conversation: ConversationSummary) => {
    const lastId = conversation.lastMessage?.id;
    if (!lastId) return;
    const res = await markRead(conversation.id, lastId);
    if (!res.ok) {
      toast.error(t('swipe.readError'));
      return;
    }
    patch(conversation.id, { unreadCount: res.data.unreadCount });
    toast.success(t('swipe.markedRead'));
    void refreshBadge();
  };

  return (
    <div className={cn(compact ? 'flex h-full flex-col' : 'mx-auto max-w-2xl')}>
      {compact ? (
        <h1 className="px-4 pt-4 font-heading text-xl font-extrabold">{t('title')}</h1>
      ) : (
        <>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-1 text-muted-foreground">{t('subtitle')}</p>
        </>
      )}

      <div className={cn('space-y-3', compact ? 'px-3 pt-3' : 'mt-5')}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <label htmlFor="chat-search" className="sr-only">
            {t('list.search')}
          </label>
          <input
            id="chat-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('list.search')}
            enterKeyHint="search"
            autoComplete="off"
            className="h-10 w-full rounded-lg border border-transparent bg-muted pl-12 pr-12 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <IconButton label={t('list.clearSearch')} icon={<X />} onClick={() => setQuery('')} className="absolute right-0 top-0 text-muted-foreground" />
          )}
        </div>

        <div role="group" aria-label={t('filters.label')} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {FILTERS.map((value) => {
            const active = value === kind;
            return (
              <button
                key={value ?? 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => onKindChange(value)}
                className={cn(
                  'press inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-bold',
                  active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'
                )}
              >
                {t(`filters.${value ?? 'all'}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div className={cn(compact ? 'min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-3' : 'mt-4')}>
        {list.status === 'loading' || list.status === 'idle' ? (
          <ListSkeleton count={5} label={t('list.label')} />
        ) : list.status === 'error' ? (
          <ListErrorState onRetry={list.retry} />
        ) : list.items.length === 0 ? (
          <ListEmptyState
            icon={<MessageCircle />}
            title={t('list.empty.title')}
            body={kind ? t(`list.emptyFiltered.${kind}`) : t('list.empty.body')}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Link href={`/${locale}/private/people`} className={buttonClass('sun')}>
                  {t('list.empty.findFriends')}
                </Link>
                <Link href={`/${locale}/private/groups`} className={buttonClass('outline')}>
                  {t('list.empty.exploreGroups')}
                </Link>
              </div>
            }
          />
        ) : shown.length === 0 ? (
          <p className="px-2 py-8 text-center text-muted-foreground" role="status">
            {t('list.searchEmpty', { query: query.trim() })}
          </p>
        ) : (
          <>
            <ul
              aria-label={t('list.label')}
              aria-busy={list.loadingMore || undefined}
              className="overflow-hidden rounded-lg border border-border bg-card"
            >
              {shown.map((conversation) => (
                <li
                  key={conversation.id}
                  className="relative after:absolute after:bottom-0 after:left-20 after:right-0 after:h-px after:bg-border last:after:hidden"
                >
                  <ConversationRow
                    conversation={conversation}
                    myId={myId}
                    timeZone={timeZone}
                    active={conversation.id === activeId}
                    onToggleMute={(c) => void toggleMute(c)}
                    onMarkRead={(c) => void markAllRead(c)}
                  />
                </li>
              ))}
            </ul>
            {!searching &&
              (list.loadMoreError ? (
                <div className="mt-4">
                  <ListErrorState onRetry={list.retry} />
                </div>
              ) : (
                list.hasMore && (
                  <>
                    <div ref={sentinelRef} aria-hidden="true" className="h-px" />
                    <LoadMoreButton
                      onClick={list.loadMore}
                      loading={list.loadingMore}
                      label={lists('loadMore')}
                      loadingLabel={lists('loadingMore')}
                    />
                  </>
                )
              ))}
          </>
        )}
      </div>
    </div>
  );
}
