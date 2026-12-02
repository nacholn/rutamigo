'use client';

import { useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Bell, PartyPopper } from 'lucide-react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import type { NotificationItem, NotificationReadState } from '@rutamigo/config';
import { LogoMark } from '@rutamigo/ui';
import { ExploreEmpty, ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { UserAvatar } from '@/components/people/UserAvatar';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useLiveNotifications } from '@/hooks/useLiveNotifications';
import { usePagedList } from '@/hooks/usePagedList';
import { privateApi } from '@/lib/api';
import { dedupeNotifications, notificationHref, notificationText } from '@/lib/notifications';

export const TEASER_SIZE = 3;
const UNREAD = { unreadOnly: true };

/**
 * Explore: my three newest unread notifications, kept live by useLiveNotifications (a
 * `notification:new` or a reconnect refetches and merges, no skeleton). Opening one marks it
 * read and drops it from the teaser.
 */
export function UnreadNotifications() {
  const t = useTranslations('private.home.notifications');
  const locale = useLocale();
  const { setBadges } = useShellBadges();
  const list = usePagedList<NotificationItem>('/api/private/notifications', UNREAD, { pageSize: TEASER_SIZE });
  const { setItems } = list;
  useLiveNotifications(UNREAD, TEASER_SIZE, setItems, list.status === 'ready');
  const items = useMemo(
    () => dedupeNotifications(list.items).filter((item) => !item.isRead).slice(0, TEASER_SIZE),
    [list.items]
  );

  const markRead = useCallback(
    (item: NotificationItem) => {
      setItems((current) => current.filter((i) => i.id !== item.id));
      void privateApi<NotificationReadState>(`/api/private/notifications/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        json: { read: true },
      }).then((res) => {
        if (res.ok) setBadges({ notifications: res.data.unreadCount });
      });
    },
    [setItems, setBadges]
  );

  return (
    <ExploreSection
      id="notifications"
      icon={<Bell />}
      title={t('title')}
      seeAll={{ href: `/${locale}/private/notifications?filter=unread`, label: t('seeAll') }}
    >
      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={1} />
      ) : list.status === 'error' ? (
        <ExploreError onRetry={list.retry} />
      ) : items.length === 0 ? (
        <ExploreEmpty
          text={t('empty')}
          action={
            <Link href={`/${locale}/private/notifications`} className={buttonClass('outline')}>
              <PartyPopper aria-hidden="true" />
              {t('all')}
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-border" aria-label={t('title')}>
          {items.map((item) => (
            <li key={item.id}>
              <TeaserRow item={item} locale={locale} onOpen={markRead} />
            </li>
          ))}
        </ul>
      )}
    </ExploreSection>
  );
}

function TeaserRow({
  item,
  locale,
  onOpen,
}: {
  item: NotificationItem;
  locale: string;
  onOpen: (item: NotificationItem) => void;
}) {
  const t = useTranslations('notifications');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const href = notificationHref(item.actionUrl, locale) ?? `/${locale}/private/notifications`;

  return (
    <Link
      href={href}
      onClick={() => onOpen(item)}
      data-testid="notification-teaser"
      className="flex min-h-14 items-center gap-3 rounded-md px-1 py-1.5 hover:bg-muted"
    >
      {item.actor ? (
        <UserAvatar name={item.actor.name} sport={item.actor.primarySport} pathBase={item.actor.avatarPathBase} className="size-10 text-sm" />
      ) : (
        <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink">
          <LogoMark className="size-6" title="" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm font-semibold">{notificationText(t, item, locale)}</span>
        <time dateTime={item.createdAt} className="text-xs text-muted-foreground">
          {format.relativeTime(new Date(item.createdAt), now)}
        </time>
      </span>
      <span className="size-2.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
    </Link>
  );
}
