'use client';

import { useCallback, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { BellOff, CheckCheck, PartyPopper } from 'lucide-react';
import { useLocale, useNow, useTranslations } from 'next-intl';
import type {
  NotificationDeleteResult,
  NotificationItem,
  NotificationReadState,
  NotificationsReadAllResult,
} from '@rutamigo/config';
import { NOTIFICATIONS_MAX_LIMIT } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { PageSubheader } from '@/components/layout/ShellSlots';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { useLiveNotifications } from '@/hooks/useLiveNotifications';
import { useRefreshNotificationBadge } from '@/hooks/useNotificationBadge';
import { usePagedList } from '@/hooks/usePagedList';
import { privateApi } from '@/lib/api';
import { browserTimeZone } from '@/lib/meetups';
import {
  dedupeNotifications,
  groupNotifications,
  newestCreatedAt,
  notificationHref,
} from '@/lib/notifications';
import { NotificationRow } from './NotificationRow';

export const NOTIFICATIONS_PAGE_SIZE = 30;

const encodeId = (id: string) => encodeURIComponent(id);

/**
 * /private/notifications (?filter=unread): newest first, grouped Today / This week / Earlier in
 * the viewer's zone, infinite scroll. Every mutation is optimistic, rolls back with a toast on
 * error and sets the bell from the response's `unreadCount`.
 */
export function NotificationsView({ now: fixedNow, timeZone: fixedZone }: { now?: Date; timeZone?: string } = {}) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useGuardedRouter();
  const { badges, setBadges } = useShellBadges();
  const refreshBadge = useRefreshNotificationBadge();
  const clock = useNow({ updateInterval: 60_000 });
  const now = fixedNow ?? clock;
  const timeZone = useMemo(() => fixedZone ?? browserTimeZone(), [fixedZone]);
  const unreadOnly = searchParams.get('filter') === 'unread';

  const params = useMemo(() => (unreadOnly ? { unreadOnly: true } : {}), [unreadOnly]);
  const pageSize = Math.min(NOTIFICATIONS_PAGE_SIZE, NOTIFICATIONS_MAX_LIMIT);
  const list = usePagedList<NotificationItem>('/api/private/notifications', params, { pageSize });
  const { setItems } = list;
  // Realtime: new or collapsed notifications (and a reconnect) refresh the first page in place.
  useLiveNotifications(params, pageSize, setItems, list.status === 'ready');
  const items = useMemo(() => dedupeNotifications(list.items), [list.items]);
  const groups = useMemo(() => groupNotifications(items, timeZone, now), [items, timeZone, now]);

  // The bell may be stale when arriving here by in-app navigation.
  useEffect(() => {
    void refreshBadge();
  }, [refreshBadge]);

  const patchItem = useCallback(
    (id: string, patch: Partial<NotificationItem>) =>
      setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item))),
    [setItems]
  );

  const setRead = useCallback(
    async (item: NotificationItem, read: boolean) => {
      const previous = { isRead: item.isRead, readAt: item.readAt };
      patchItem(item.id, { isRead: read, readAt: read ? (item.readAt ?? new Date().toISOString()) : null });
      const res = await privateApi<NotificationReadState>(`/api/private/notifications/${encodeId(item.id)}`, {
        method: 'PATCH',
        json: { read },
      });
      if (!res.ok) {
        patchItem(item.id, previous);
        toast.error(t('errors.read'));
        return;
      }
      patchItem(item.id, { isRead: res.data.isRead, readAt: res.data.readAt });
      setBadges({ notifications: res.data.unreadCount });
    },
    [patchItem, setBadges, t]
  );

  const remove = useCallback(
    async (item: NotificationItem) => {
      let removed: { item: NotificationItem; index: number } | null = null;
      setItems((current) => {
        const index = current.findIndex((i) => i.id === item.id);
        if (index < 0) return current;
        removed = { item: current[index] as NotificationItem, index };
        return current.filter((i) => i.id !== item.id);
      });
      const res = await privateApi<NotificationDeleteResult>(`/api/private/notifications/${encodeId(item.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setItems((current) => {
          const back = removed as { item: NotificationItem; index: number } | null;
          if (!back || current.some((i) => i.id === item.id)) return current;
          const next = [...current];
          next.splice(Math.min(back.index, next.length), 0, back.item);
          return next;
        });
        toast.error(t('errors.delete'));
        return;
      }
      setBadges({ notifications: res.data.unreadCount });
    },
    [setItems, setBadges, t]
  );

  const markAllRead = useCallback(async () => {
    const before = newestCreatedAt(items);
    if (!before) return;
    const cutoff = Date.parse(before);
    const previous = new Map(items.map((item) => [item.id, { isRead: item.isRead, readAt: item.readAt }]));
    const readAt = new Date().toISOString();
    setItems((current) =>
      current.map((item) =>
        !item.isRead && Date.parse(item.createdAt) <= cutoff ? { ...item, isRead: true, readAt } : item
      )
    );
    const res = await privateApi<NotificationsReadAllResult>('/api/private/notifications/read-all', {
      method: 'POST',
      json: { before },
    });
    if (!res.ok) {
      setItems((current) => current.map((item) => ({ ...item, ...(previous.get(item.id) ?? {}) })));
      toast.error(t('errors.readAll'));
      return;
    }
    setBadges({ notifications: res.data.unreadCount });
    toast.success(t('allRead'));
  }, [items, setItems, setBadges, t]);

  const open = useCallback(
    (item: NotificationItem) => {
      if (!item.isRead) void setRead(item, true);
      const href = notificationHref(item.actionUrl, locale);
      if (href) router.push(href);
    },
    [locale, router, setRead]
  );

  const toggleRead = useCallback((item: NotificationItem) => void setRead(item, !item.isRead), [setRead]);
  const onDelete = useCallback((item: NotificationItem) => void remove(item), [remove]);

  const hasUnread = badges.notifications > 0 || items.some((item) => !item.isRead);

  return (
    <div className="mx-auto max-w-2xl">
      <PageSubheader>
        <nav aria-label={t('filter.label')} className="mr-auto">
          <ul className="flex gap-1 rounded-full bg-muted p-1">
            {(['all', 'unread'] as const).map((filter) => {
              const active = (filter === 'unread') === unreadOnly;
              return (
                <li key={filter}>
                  <Link
                    href={filter === 'all' ? pathname : `${pathname}?filter=unread`}
                    replace
                    scroll={false}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center rounded-full px-4 text-sm font-bold transition-colors',
                      active ? 'bg-foreground text-background shadow-card' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(`filter.${filter}`)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <button
          type="button"
          onClick={() => void markAllRead()}
          disabled={!hasUnread || items.length === 0}
          title={t('markAllRead')}
          aria-label={t('markAllRead')}
          className={buttonClass('ghost', 'h-11 px-3 text-sm')}
        >
          <CheckCheck aria-hidden="true" />
          <span className="hidden sm:inline" aria-hidden="true">{t('markAllRead')}</span>
        </button>
      </PageSubheader>

      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>

      <div className="mt-6">
        {list.status === 'loading' || list.status === 'idle' ? (
          <ListSkeleton count={5} />
        ) : list.status === 'error' ? (
          <ListErrorState onRetry={list.retry} />
        ) : items.length === 0 ? (
          unreadOnly ? (
            <ListEmptyState
              icon={<PartyPopper />}
              title={t('emptyUnread.title')}
              body={t('emptyUnread.body')}
              action={
                <Link href={pathname} replace className={buttonClass('outline')}>
                  {t('emptyUnread.showAll')}
                </Link>
              }
            />
          ) : (
            <ListEmptyState icon={<BellOff />} title={t('empty.title')} body={t('empty.body')} />
          )
        ) : (
          <div className="space-y-6" role="region" aria-label={t('listLabel')}>
            {groups.map((group, index) => {
              const last = index === groups.length - 1;
              const headingId = `notifications-${group.section}-${index}`;
              return (
                <section key={`${group.section}-${index}`} aria-labelledby={headingId} className="space-y-3">
                  <h2 id={headingId} className="text-sm font-extrabold uppercase tracking-wide text-muted-foreground">
                    {t(`sections.${group.section}`)}
                  </h2>
                  <ListGrid
                    label={t(`sections.${group.section}`)}
                    className="md:grid-cols-1 lg:grid-cols-1"
                    {...(last
                      ? {
                          hasMore: list.hasMore,
                          loadingMore: list.loadingMore,
                          onLoadMore: list.loadMore,
                          loadMoreError: list.loadMoreError,
                          onRetry: list.retry,
                        }
                      : {})}
                  >
                    {group.items.map((item) => (
                      <NotificationRow
                        key={item.id}
                        item={item}
                        onOpen={open}
                        onToggleRead={toggleRead}
                        onDelete={onDelete}
                      />
                    ))}
                  </ListGrid>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
