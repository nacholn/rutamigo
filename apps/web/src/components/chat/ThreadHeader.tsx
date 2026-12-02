'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ConversationDetail } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { ActionMenu, type ActionMenuItem } from '@/components/ui/ActionMenu';
import { BackButton } from '@/components/ui/BackButton';
import { iconButtonClass } from '@/components/ui/IconButton';
import { usePresence } from '@/hooks/usePresence';
import { MUTE_OPTIONS, chatListPath, conversationTitle, isMutedForever, type MuteOption } from '@/lib/chat';
import { privateGroupPath } from '@/lib/groups';
import { formatMeetupShort, privateMeetupPath } from '@/lib/meetups';
import { ConversationAvatar } from './ConversationAvatar';

/** Where the title leads: the person, the group or the meetup. */
function detailHref(locale: string, detail: ConversationDetail): string | null {
  if (detail.kind === 'dm') return detail.otherUser ? `/${locale}/private/users/${encodeURIComponent(detail.otherUser.userId)}` : null;
  if (detail.kind === 'group') return detail.group ? privateGroupPath(locale, detail.group.slug) : null;
  return detail.meetup ? privateMeetupPath(locale, detail.meetup.id) : null;
}

/**
 * Top bar of a thread (CHAT_UX.md, "Cabecera"): back to the list, avatar + title (link to the
 * profile / group / meetup) and a live subtitle — "Ana is typing…" first, then online (DM),
 * members (group) or sport and date (meetup). The bell opens the mute menu (ActionMenu: a
 * dropdown with a mouse, a bottom sheet on touch).
 */
export function ThreadHeader({
  detail,
  timeZone,
  onMute,
  typingText = null,
  showBack = true,
}: {
  detail: ConversationDetail;
  timeZone: string;
  onMute: (option: MuteOption | null) => void;
  /** Who is typing right now (already translated), or null. */
  typingText?: string | null;
  /** Hidden in the desktop two-pane layout (the list is beside it). */
  showBack?: boolean;
}) {
  const t = useTranslations('chat');
  const sports = useTranslations('sports');
  const locale = useLocale();
  const online = usePresence(detail.kind === 'dm' ? detail.otherUser?.userId : null);
  const title = conversationTitle(detail, t('list.unknown'));
  const href = detailHref(locale, detail);
  const [open, setOpen] = useState(false);

  const subtitle = typingText ? (
    <span className="font-semibold text-primary" data-testid="header-typing">
      {typingText}
    </span>
  ) : detail.kind === 'dm' ? (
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

  const items: ActionMenuItem[] = [
    ...MUTE_OPTIONS.map((option) => ({
      key: option,
      label: t(`mute.options.${option}`),
      icon: <BellOff />,
      onSelect: () => onMute(option),
    })),
    ...(detail.isMuted
      ? [{ key: 'unmute', label: t('mute.unmute'), icon: <BellRing />, onSelect: () => onMute(null), current: true }]
      : []),
  ];

  const heading = (
    <>
      <ConversationAvatar conversation={detail} title={title} className="size-10" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-heading text-base font-bold">{title}</span>
        {subtitle && (
          <span className="block truncate text-xs text-muted-foreground" aria-live={typingText ? 'polite' : undefined}>
            {subtitle}
          </span>
        )}
      </span>
    </>
  );

  return (
    <header className="flex h-subheader shrink-0 items-center gap-1 border-b border-border bg-card px-2 sm:px-4">
      {showBack && <BackButton fallbackHref={chatListPath(locale)} label={t('thread.backToList')} />}
      <h1 className="flex min-w-0 flex-1">
        {href ? (
          <Link href={href} className="press flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-1 hover:bg-muted">
            {heading}
          </Link>
        ) : (
          <span className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-1">{heading}</span>
        )}
      </h1>
      <ActionMenu
        open={open}
        onOpenChange={setOpen}
        title={t('mute.title')}
        caption={mutedLabel ?? t('mute.title')}
        items={items}
        closeLabel={t('message.close')}
        data-testid="mute-menu"
        trigger={
          <button
            type="button"
            aria-label={mutedLabel ? `${t('mute.menu')} (${mutedLabel})` : t('mute.menu')}
            title={mutedLabel ?? t('mute.menu')}
            onClick={() => setOpen((value) => !value)}
            className={iconButtonClass('ghost', cn(detail.isMuted && 'text-muted-foreground'))}
          >
            {detail.isMuted ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
          </button>
        }
      />
    </header>
  );
}
