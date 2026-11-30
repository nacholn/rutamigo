'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, BellOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ConversationDetail } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { BackButton } from '@/components/ui/BackButton';
import { usePresence } from '@/hooks/usePresence';
import { MUTE_OPTIONS, chatListPath, conversationTitle, isMutedForever, type MuteOption } from '@/lib/chat';
import { privateGroupPath } from '@/lib/groups';
import { formatMeetupShort, privateMeetupPath } from '@/lib/meetups';
import { ConversationAvatar } from './ConversationAvatar';

const menuItem = 'flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-foreground hover:bg-muted';

/** Where the title leads: the person, the group or the meetup. */
function detailHref(locale: string, detail: ConversationDetail): string | null {
  if (detail.kind === 'dm') return detail.otherUser ? `/${locale}/private/users/${encodeURIComponent(detail.otherUser.userId)}` : null;
  if (detail.kind === 'group') return detail.group ? privateGroupPath(locale, detail.group.slug) : null;
  return detail.meetup ? privateMeetupPath(locale, detail.meetup.id) : null;
}

/**
 * Top bar of a thread: back to the list, avatar + title (link to the profile / group / meetup),
 * a subtitle (online for a friend, members of a group, sport and date of a meetup) and the mute
 * menu (1 h, 8 h, 1 day, until I unmute; or unmute).
 */
export function ThreadHeader({
  detail,
  timeZone,
  onMute,
}: {
  detail: ConversationDetail;
  timeZone: string;
  onMute: (option: MuteOption | null) => void;
}) {
  const t = useTranslations('chat');
  const sports = useTranslations('sports');
  const locale = useLocale();
  const online = usePresence(detail.kind === 'dm' ? detail.otherUser?.userId : null);
  const title = conversationTitle(detail, t('list.unknown'));
  const href = detailHref(locale, detail);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const close = () => {
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
        items[next]?.focus();
        e.preventDefault();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !triggerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const subtitle =
    detail.kind === 'dm' ? (
      online ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-success" aria-hidden="true" />
          {t('thread.online')}
        </span>
      ) : null
    ) : detail.kind === 'group' ? (
      detail.group ? t('thread.members', { count: detail.group.memberCount }) : null
    ) : detail.meetup ? (
      <span className="inline-flex items-center gap-2">
        <SportBadge sport={detail.meetup.sport}>{sports(`${detail.meetup.sport}.name`)}</SportBadge>
        <span className="tabular">{formatMeetupShort(detail.meetup.startsAt, locale, timeZone)}</span>
      </span>
    ) : null;

  const mutedLabel = detail.isMuted
    ? isMutedForever(detail.mutedUntil)
      ? t('mute.mutedForever')
      : t('mute.mutedUntil', { time: formatMeetupShort(detail.mutedUntil!, locale, timeZone) })
    : null;

  const choose = (option: MuteOption | null) => {
    setOpen(false);
    triggerRef.current?.focus();
    onMute(option);
  };

  const heading = (
    <>
      <ConversationAvatar conversation={detail} title={title} className="size-10" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-heading text-base font-bold">{title}</span>
        {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
      </span>
    </>
  );

  return (
    <header className="flex h-subheader shrink-0 items-center gap-2 border-b border-border bg-background/95 px-2 backdrop-blur sm:px-4">
      <BackButton fallbackHref={chatListPath(locale)} label={t('thread.backToList')} />
      <h1 className="flex min-w-0 flex-1">
        {href ? (
          <Link href={href} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-1 hover:bg-muted">
            {heading}
          </Link>
        ) : (
          <span className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-1">{heading}</span>
        )}
      </h1>
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={mutedLabel ? `${t('mute.menu')} (${mutedLabel})` : t('mute.menu')}
          title={mutedLabel ?? t('mute.menu')}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-full transition-colors hover:bg-muted',
            detail.isMuted ? 'text-muted-foreground' : 'text-foreground'
          )}
        >
          {detail.isMuted ? <BellOff className="size-5" aria-hidden="true" /> : <Bell className="size-5" aria-hidden="true" />}
        </button>
        {open && (
          <div
            ref={menuRef}
            role="menu"
            aria-label={t('mute.title')}
            className="absolute right-0 top-full z-dialog mt-1 w-64 rounded-2xl border border-border bg-card p-2 shadow-raised"
          >
            <p className="px-3 py-2 text-xs font-bold uppercase text-muted-foreground">{mutedLabel ?? t('mute.title')}</p>
            {MUTE_OPTIONS.map((option) => (
              <button key={option} type="button" role="menuitem" className={menuItem} onClick={() => choose(option)}>
                {t(`mute.options.${option}`)}
              </button>
            ))}
            {detail.isMuted && (
              <button type="button" role="menuitem" className={cn(menuItem, 'font-bold')} onClick={() => choose(null)}>
                {t('mute.unmute')}
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
