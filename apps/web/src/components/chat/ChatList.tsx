'use client';

import { useEffect, useMemo } from 'react';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { CONVERSATION_KINDS, type ConversationKind } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ListEmptyState, ListErrorState, ListSkeleton, LoadMoreButton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useConversationList } from '@/hooks/useConversationList';
import { useInView } from '@/hooks/useInView';
import { browserTimeZone } from '@/lib/meetups';
import { ConversationRow } from './ConversationRow';

const FILTERS: readonly (ConversationKind | null)[] = [null, ...CONVERSATION_KINDS];

/**
 * /private/chat: filter chips (All · Friends · Groups · Meetups) and the live conversation list
 * (one column, infinite scroll). `kind` comes from the URL (`?kind=dm`), `onKindChange` writes it.
 */
export function ChatList({ kind, onKindChange }: { kind: ConversationKind | null; onKindChange: (kind: ConversationKind | null) => void }) {
  const t = useTranslations('chat');
  const lists = useTranslations('lists');
  const locale = useLocale();
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const list = useConversationList(kind, myId);
  const timeZone = useMemo(browserTimeZone, []);
  const [sentinelRef, inView] = useInView({ rootMargin: '0px 0px 400px 0px' });
  const canLoad = list.hasMore && !list.loadingMore && !list.loadMoreError;
  const { loadMore } = list;
  useEffect(() => {
    if (inView && canLoad) loadMore();
  }, [inView, canLoad, loadMore]);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-1 text-muted-foreground">{t('subtitle')}</p>

      <div role="group" aria-label={t('filters.label')} className="mt-5 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((value) => {
          const active = value === kind;
          return (
            <button
              key={value ?? 'all'}
              type="button"
              aria-pressed={active}
              onClick={() => onKindChange(value)}
              className={cn(
                'inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-bold transition-colors',
                active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'
              )}
            >
              {t(`filters.${value ?? 'all'}`)}
            </button>
          );
        })}
      </div>

      <div className="mt-5">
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
        ) : (
          <>
            <ul aria-label={t('list.label')} aria-busy={list.loadingMore || undefined} className="space-y-2">
              {list.items.map((conversation) => (
                <li key={conversation.id}>
                  <ConversationRow conversation={conversation} myId={myId} timeZone={timeZone} />
                </li>
              ))}
            </ul>
            {list.loadMoreError ? (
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
