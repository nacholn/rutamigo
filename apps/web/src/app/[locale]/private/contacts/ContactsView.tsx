'use client';

import { useCallback, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Ban, Check, Inbox, Search, Send, UsersRound, X } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { BlockedUser, Friend, FriendRequestItem } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';
import { UserListCard } from '@/components/people/UserListCard';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { Button, Field, TextInput, buttonClass } from '@/components/ui/form';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagedList, type PagedList } from '@/hooks/usePagedList';
import { useRelationshipActions } from '@/hooks/useRelationshipActions';
import type { ApiResult } from '@/lib/api';
import {
  CONTACTS_TABS,
  readContactsTab,
  readRequestsDirection,
  socialErrorReason,
  type ContactsTab,
  type RequestsDirection,
} from '@/lib/social';

const rowButton = 'h-11 flex-1 px-4 text-sm sm:flex-none';

/**
 * Contacts: Friends (name search, infinite scroll) · Requests (received / sent) · Blocked.
 * The tab and the requests direction live in the URL (`?tab=requests&direction=sent`), so
 * notifications and the back button land on the right one.
 */
export function ContactsView() {
  const t = useTranslations('social.contacts');
  const searchParams = useSearchParams();
  const tab = readContactsTab(searchParams.get('tab'));
  const direction = readRequestsDirection(searchParams.get('direction'));

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>

      <ContactsTabs active={tab} />

      <div className="mt-6">
        {tab === 'friends' && <FriendsTab />}
        {tab === 'requests' && <RequestsTab direction={direction} />}
        {tab === 'blocked' && <BlockedTab />}
      </div>
    </div>
  );
}

function ContactsTabs({ active }: { active: ContactsTab }) {
  const t = useTranslations('social.contacts');
  const pathname = usePathname();
  const { badges } = useShellBadges();

  return (
    <nav aria-label={t('tabsLabel')} className="mt-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 rounded-full bg-muted p-1">
        {CONTACTS_TABS.map((tab) => {
          const isActive = tab === active;
          const count = tab === 'requests' ? badges.friendRequests : 0;
          return (
            <li key={tab} className="flex-1">
              <Link
                href={tab === 'friends' ? pathname : `${pathname}?tab=${tab}`}
                replace
                scroll={false}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
                  isActive ? 'bg-ink text-paper shadow-card' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(`tabs.${tab}`)}
                <NavBadge count={count} />
                <NavBadgeLabel count={count} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Empty list with a "find people" action. */
function FindPeopleAction() {
  const t = useTranslations('social.contacts');
  const locale = useLocale();
  return (
    <Link href={`/${locale}/private/people`} className={buttonClass('sun')}>
      <Search aria-hidden="true" />
      {t('findPeople')}
    </Link>
  );
}

/** Loading / error / empty around a list, the same for every tab. */
function ListStates<T>({
  list,
  empty,
  label,
  children,
}: {
  list: PagedList<T>;
  empty: ReactNode;
  label: string;
  children: (items: T[]) => ReactNode;
}) {
  if (list.status === 'loading' || list.status === 'idle') return <ListSkeleton count={4} />;
  if (list.status === 'error') return <ListErrorState onRetry={list.retry} />;
  if (list.items.length === 0) return <>{empty}</>;
  return (
    <ListGrid
      label={label}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      onLoadMore={list.loadMore}
      loadMoreError={list.loadMoreError}
      onRetry={list.retry}
    >
      {children(list.items)}
    </ListGrid>
  );
}

/**
 * Optimistic removal from a paged list: the row goes at once; `restore` puts it back where it
 * was if the call fails.
 */
function useOptimisticRemove<T>(list: PagedList<T>, keyOf: (item: T) => string) {
  return useCallback(
    (key: string) => {
      let removed: { item: T; index: number } | null = null;
      list.setItems((items) => {
        const index = items.findIndex((item) => keyOf(item) === key);
        if (index < 0) return items;
        removed = { item: items[index] as T, index };
        return items.filter((_, i) => i !== index);
      });
      return () =>
        list.setItems((items) => {
          if (!removed || items.some((item) => keyOf(item) === key)) return items;
          const next = [...items];
          next.splice(Math.min(removed.index, next.length), 0, removed.item);
          return next;
        });
    },
    [list, keyOf]
  );
}

/** Failures after which the row is gone anyway (answered elsewhere, person unavailable). */
const isGoneAnyway = (result: ApiResult<unknown>) => {
  const reason = socialErrorReason(result);
  return reason === 'not_pending' || reason === 'user_not_available' || reason === 'already_friends';
};

function FriendsTab() {
  const t = useTranslations('social.contacts');
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 300);
  const list = usePagedList<Friend>('/api/private/friends', { q });

  return (
    <div className="space-y-5">
      <form role="search" onSubmit={(e) => e.preventDefault()} className="max-w-md">
        <Field id="friends-search" label={t('searchLabel')}>
          {(aria) => (
            <TextInput
              {...aria}
              type="search"
              autoComplete="off"
              enterKeyHint="search"
              placeholder={t('searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
        </Field>
      </form>
      <ListStates
        list={list}
        label={t('tabs.friends')}
        empty={
          q ? (
            <ListEmptyState icon={<Search />} title={t('friendsSearchEmpty.title')} body={t('friendsSearchEmpty.body')} />
          ) : (
            <ListEmptyState
              icon={<UsersRound />}
              title={t('friendsEmpty.title')}
              body={t('friendsEmpty.body')}
              action={<FindPeopleAction />}
            />
          )
        }
      >
        {(items) => items.map((friend) => <UserListCard key={friend.userId} user={friend} />)}
      </ListStates>
    </div>
  );
}

function RequestsTab({ direction }: { direction: RequestsDirection }) {
  const t = useTranslations('social.contacts');
  const pathname = usePathname();
  const list = usePagedList<FriendRequestItem>('/api/private/friend-requests', { direction });
  const removeRow = useOptimisticRemove(list, requestKey);

  return (
    <div className="space-y-5">
      <div role="group" aria-label={t('directionLabel')} className="flex gap-2">
        {(['received', 'sent'] as const).map((d) => (
          <Link
            key={d}
            href={d === 'received' ? `${pathname}?tab=requests` : `${pathname}?tab=requests&direction=sent`}
            replace
            scroll={false}
            aria-current={d === direction ? 'true' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors',
              d === direction
                ? 'border-primary bg-primary-soft text-foreground'
                : 'border-input bg-card text-muted-foreground hover:text-foreground'
            )}
          >
            {d === 'received' ? <Inbox className="size-4" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
            {t(d)}
          </Link>
        ))}
      </div>
      <ListStates
        list={list}
        label={t(direction)}
        empty={
          direction === 'received' ? (
            <ListEmptyState icon={<Inbox />} title={t('receivedEmpty.title')} body={t('receivedEmpty.body')} />
          ) : (
            <ListEmptyState
              icon={<Send />}
              title={t('sentEmpty.title')}
              body={t('sentEmpty.body')}
              action={<FindPeopleAction />}
            />
          )
        }
      >
        {(items) => items.map((item) => <RequestRow key={item.id} item={item} onRemove={removeRow} />)}
      </ListStates>
    </div>
  );
}

const requestKey = (item: FriendRequestItem) => item.id;
const userKey = (item: BlockedUser) => item.userId;

function RequestRow({ item, onRemove }: { item: FriendRequestItem; onRemove: (key: string) => () => void }) {
  const t = useTranslations('social');
  const format = useFormatter();
  const actions = useRelationshipActions(item.user.userId);
  const name = item.user.name;

  const run = async (call: () => Promise<ApiResult<unknown>>) => {
    const restore = onRemove(item.id);
    const res = await call();
    if (!res.ok && !isGoneAnyway(res)) restore();
  };

  const date = format.dateTime(new Date(item.createdAt), { day: 'numeric', month: 'short' });

  return (
    <UserListCard
      user={item.user}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto w-full text-xs text-muted-foreground sm:w-auto">
            {item.direction === 'received' ? t('contacts.receivedOn', { date }) : t('contacts.sentOn', { date })}
          </p>
          {item.direction === 'received' ? (
            <>
              <Button
                variant="outline"
                className={rowButton}
                aria-label={t('actions.rejectNamed', { name })}
                disabled={actions.busy !== null}
                onClick={() => void run(() => actions.reject(item.id))}
              >
                <X aria-hidden="true" />
                {t('actions.reject')}
              </Button>
              <Button
                className={rowButton}
                aria-label={t('actions.acceptNamed', { name })}
                disabled={actions.busy !== null}
                onClick={() => void run(() => actions.accept(item.id))}
              >
                <Check aria-hidden="true" />
                {t('actions.accept')}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              className={rowButton}
              aria-label={t('actions.cancelNamed', { name })}
              disabled={actions.busy !== null}
              onClick={() => void run(() => actions.cancel(item.id))}
            >
              <X aria-hidden="true" />
              {t('actions.cancel')}
            </Button>
          )}
        </div>
      }
    />
  );
}

function BlockedTab() {
  const t = useTranslations('social.contacts');
  const list = usePagedList<BlockedUser>('/api/private/blocks', {});
  const removeRow = useOptimisticRemove(list, userKey);

  return (
    <ListStates
      list={list}
      label={t('tabs.blocked')}
      empty={<ListEmptyState icon={<Ban />} title={t('blockedEmpty.title')} body={t('blockedEmpty.body')} />}
    >
      {(items) => items.map((user) => <BlockedRow key={user.userId} user={user} onRemove={removeRow} />)}
    </ListStates>
  );
}

function BlockedRow({ user, onRemove }: { user: BlockedUser; onRemove: (key: string) => () => void }) {
  const t = useTranslations('social');
  const format = useFormatter();
  const actions = useRelationshipActions(user.userId);

  const unblock = async () => {
    const restore = onRemove(user.userId);
    const res = await actions.unblock();
    if (!res.ok) restore();
  };

  return (
    <UserListCard
      user={user}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-xs text-muted-foreground">
            {t('contacts.blockedOn', {
              date: format.dateTime(new Date(user.blockedAt), { day: 'numeric', month: 'short', year: 'numeric' }),
            })}
          </p>
          <Button
            variant="outline"
            className={rowButton}
            aria-label={t('actions.unblockNamed', { name: user.name })}
            disabled={actions.busy !== null}
            onClick={() => void unblock()}
          >
            {t('actions.unblock')}
          </Button>
        </div>
      }
    />
  );
}
