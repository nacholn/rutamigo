'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { BellOff, BellRing, CheckCheck, MoreHorizontal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ChatMessagePreview, ConversationSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ActionMenu, type ActionMenuItem } from '@/components/ui/ActionMenu';
import { iconButtonClass } from '@/components/ui/IconButton';
import { SwipeRow } from '@/components/ui/SwipeRow';
import { chatThreadPath, conversationTitle, formatUnread } from '@/lib/chat';
import { haptic } from '@/lib/haptics';
import { dayKeyOf, formatMeetupTime } from '@/lib/meetups';
import { ConversationAvatar } from './ConversationAvatar';

/** Minimal translator over the `chat` namespace (useTranslations / createTranslator). */
export type ChatTranslator = (key: string, values?: Record<string, string | number>) => string;

/** The last-message line of a row: hidden, deleted, system and photo variants translated. */
export function previewText(t: ChatTranslator, preview: ChatMessagePreview | null, myId: string | null, isDm: boolean): string {
  if (!preview) return t('preview.none');
  if (preview.hidden) return t('preview.hidden');
  if (preview.deleted) return t('preview.deleted');
  if (preview.kind === 'system' && preview.systemCode) {
    return t(`preview.${preview.systemCode}`, { name: preview.subjectName ?? t('system.someone') });
  }
  const text = preview.body || (preview.hasImage ? t('preview.photo') : '');
  if (myId && preview.senderId === myId) return t('preview.you', { text });
  // In a DM the other person is the title already.
  if (isDm || !preview.senderName) return text;
  return t('preview.from', { name: preview.senderName, text });
}

/** "09:30" today, "lun, 3 dic" before (the viewer's zone). */
export function activityLabel(instant: string, locale: string, timeZone: string, now = new Date()): string {
  if (dayKeyOf(instant, timeZone) === dayKeyOf(now, timeZone)) return formatMeetupTime(instant, locale, timeZone);
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(instant));
}

/** How long a touch must last to open the row menu (same as a message). */
const ROW_LONG_PRESS_MS = 500;

export interface ConversationRowProps {
  conversation: ConversationSummary;
  myId: string | null;
  timeZone: string;
  /** The open conversation in the desktop two-pane layout. */
  active?: boolean;
  /** Mute forever / unmute (swipe left or the row menu). */
  onToggleMute?: (conversation: ConversationSummary) => void;
  /** Mark everything read (swipe right or the row menu). */
  onMarkRead?: (conversation: ConversationSummary) => void;
}

/**
 * One conversation in the list (CHAT_UX.md, "Lista"): a dense row (WhatsApp) with a 52px avatar,
 * title + time, last message + muted icon + unread pill. Unread → bold title and time in primary.
 * Touch: swipe right = mark read, swipe left = mute / unmute, long-press = the same actions in a
 * sheet. Mouse and screen readers: the "…" button.
 */
export function ConversationRow({ conversation, myId, timeZone, active = false, onToggleMute, onMarkRead }: ConversationRowProps) {
  const t = useTranslations('chat');
  const locale = useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  const title = conversationTitle(conversation, t('list.unknown'));
  const count = conversation.unreadCount > 0 ? formatUnread(conversation.unreadCount) : null;
  const unread = conversation.isMuted ? null : count;
  const preview = previewText(t, conversation.lastMessage, myId, conversation.kind === 'dm');
  const href = chatThreadPath(locale, conversation.id);
  const canRead = Boolean(onMarkRead && conversation.unreadCount > 0 && conversation.lastMessage);

  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const items: ActionMenuItem[] = [
    ...(canRead ? [{ key: 'read', label: t('swipe.read'), icon: <CheckCheck />, onSelect: () => onMarkRead!(conversation) }] : []),
    ...(onToggleMute
      ? [
          {
            key: 'mute',
            label: conversation.isMuted ? t('swipe.unmute') : t('swipe.mute'),
            icon: conversation.isMuted ? <BellRing /> : <BellOff />,
            onSelect: () => onToggleMute(conversation),
          },
        ]
      : []),
  ];

  const row = (
    <div className="group relative">
      <Link
        href={href}
        data-testid="conversation-row"
        data-conversation-id={conversation.id}
        aria-current={active ? 'page' : undefined}
        onClick={(e) => {
          if (longPressed.current) {
            e.preventDefault();
            longPressed.current = false;
          }
        }}
        onContextMenu={(e) => {
          if (items.length === 0) return;
          e.preventDefault();
          setMenuOpen(true);
        }}
        onTouchStart={() => {
          if (items.length === 0) return;
          cancelPress();
          longPressed.current = false;
          pressTimer.current = setTimeout(() => {
            longPressed.current = true;
            haptic('medium');
            setMenuOpen(true);
          }, ROW_LONG_PRESS_MS);
        }}
        onTouchEnd={cancelPress}
        onTouchMove={cancelPress}
        className={cn(
          'flex min-h-16 items-center gap-3 px-3 py-2 transition-colors duration-fast select-none [-webkit-touch-callout:none] active:bg-muted pointer-fine:hover:bg-muted/60',
          active && 'bg-muted'
        )}
      >
        <ConversationAvatar conversation={conversation} title={title} className="size-12" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-card-foreground', unread ? 'font-extrabold' : 'font-bold')}>{title}</span>
            <time
              dateTime={conversation.activityAt}
              className={cn('shrink-0 text-xs tabular', unread ? 'font-bold text-primary' : 'text-muted-foreground')}
            >
              {activityLabel(conversation.activityAt, locale, timeZone)}
            </time>
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span
              data-testid="conversation-preview"
              className={cn(
                'min-w-0 flex-1 truncate text-sm',
                unread ? 'font-semibold text-foreground' : 'text-muted-foreground',
                (conversation.lastMessage?.hidden || conversation.lastMessage?.deleted) && 'italic'
              )}
            >
              {preview}
            </span>
            {conversation.isMuted && (
              <>
                <BellOff className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">{t('list.muted')}</span>
              </>
            )}
            {unread && (
              <span
                data-testid="unread-count"
                className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-extrabold text-primary-foreground tabular"
              >
                <span aria-hidden="true">{unread}</span>
                <span className="sr-only">{t('list.unread', { count: unread })}</span>
              </span>
            )}
          </span>
        </span>
      </Link>
      {items.length > 0 && (
        <ActionMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          title={t('list.rowActions', { title })}
          items={items}
          closeLabel={t('message.close')}
          trigger={
            <button
              type="button"
              aria-label={t('list.rowActions', { title })}
              onClick={() => setMenuOpen((open) => !open)}
              className={iconButtonClass(
                'ghost',
                'absolute right-2 top-1/2 -translate-y-1/2 bg-card text-muted-foreground opacity-0 shadow-card transition-opacity duration-fast focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:sr-only pointer-coarse:focus-visible:not-sr-only'
              )}
            >
              <MoreHorizontal aria-hidden="true" />
            </button>
          }
        />
      )}
    </div>
  );

  if (!onToggleMute && !canRead) return row;
  return (
    <SwipeRow
      start={
        canRead
          ? { label: t('swipe.read'), icon: <CheckCheck />, tone: 'bg-secondary text-secondary-foreground', onTrigger: () => onMarkRead!(conversation) }
          : undefined
      }
      end={
        onToggleMute
          ? {
              label: conversation.isMuted ? t('swipe.unmute') : t('swipe.mute'),
              icon: conversation.isMuted ? <BellRing /> : <BellOff />,
              tone: 'bg-muted-foreground text-background',
              onTrigger: () => onToggleMute(conversation),
            }
          : undefined
      }
    >
      {row}
    </SwipeRow>
  );
}
