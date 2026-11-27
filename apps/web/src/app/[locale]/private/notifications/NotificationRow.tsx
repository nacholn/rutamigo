'use client';

import { Mail, MailOpen, Trash2 } from 'lucide-react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import type { NotificationItem } from '@rutamigo/config';
import { LogoMark, cn } from '@rutamigo/ui';
import { UserAvatar } from '@/components/people/UserAvatar';
import { notificationText } from '@/lib/notifications';

const actionButton =
  'flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground [&_svg]:size-5';

/**
 * One notification: tap the body to open it (marks it read), or use the two 44px buttons
 * (read / unread, delete). The text is rendered here from type + data + actor, in the
 * viewer's current language.
 */
export function NotificationRow({
  item,
  onOpen,
  onToggleRead,
  onDelete,
}: {
  item: NotificationItem;
  onOpen: (item: NotificationItem) => void;
  onToggleRead: (item: NotificationItem) => void;
  onDelete: (item: NotificationItem) => void;
}) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const text = notificationText(t, item, locale);
  const created = new Date(item.createdAt);

  return (
    <article
      data-testid="notification-row"
      data-unread={item.isRead ? undefined : ''}
      className={cn(
        'flex items-stretch gap-1 rounded-2xl border shadow-card transition-colors',
        item.isRead ? 'border-border bg-card' : 'border-primary/40 bg-primary-soft'
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex min-h-22 min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {item.actor ? (
          <UserAvatar name={item.actor.name} sport={item.actor.primarySport} />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-ink"
          >
            <LogoMark className="size-8" title="" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={cn('block break-words text-card-foreground', item.isRead ? 'font-medium' : 'font-bold')}>
            {text}
          </span>
          <time dateTime={item.createdAt} className="mt-1 block text-sm text-muted-foreground tabular">
            {format.relativeTime(created, now)}
          </time>
        </span>
        {!item.isRead && (
          <>
            <span aria-hidden="true" data-testid="unread-dot" className="mt-2 size-2.5 shrink-0 rounded-full bg-primary" />
            <span className="sr-only">{t('unread')}</span>
          </>
        )}
      </button>
      <div className="flex shrink-0 flex-col justify-center py-1 pr-1">
        <button
          type="button"
          onClick={() => onToggleRead(item)}
          aria-label={item.isRead ? t('markUnread') : t('markRead')}
          title={item.isRead ? t('markUnread') : t('markRead')}
          className={actionButton}
        >
          {item.isRead ? <Mail aria-hidden="true" /> : <MailOpen aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => onDelete(item)}
          aria-label={t('delete')}
          title={t('delete')}
          className={cn(actionButton, 'hover:text-destructive')}
        >
          <Trash2 aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
