'use client';

import Link from 'next/link';
import { BellOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ChatMessagePreview, ConversationSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { chatThreadPath, conversationTitle, formatUnread } from '@/lib/chat';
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

/** One conversation in /private/chat: avatar, title, time, last message, unread and muted. */
export function ConversationRow({
  conversation,
  myId,
  timeZone,
}: {
  conversation: ConversationSummary;
  myId: string | null;
  timeZone: string;
}) {
  const t = useTranslations('chat');
  const locale = useLocale();
  const title = conversationTitle(conversation, t('list.unknown'));
  const unread = conversation.isMuted ? null : formatUnread(conversation.unreadCount);
  const preview = previewText(t, conversation.lastMessage, myId, conversation.kind === 'dm');

  return (
    <Link
      href={chatThreadPath(locale, conversation.id)}
      data-testid="conversation-row"
      data-conversation-id={conversation.id}
      className={cn(
        'flex min-h-18 items-center gap-3 rounded-2xl border px-3 py-3 transition-colors hover:bg-muted',
        unread ? 'border-primary/40 bg-primary-soft' : 'border-border bg-card'
      )}
    >
      <ConversationAvatar conversation={conversation} title={title} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-card-foreground', unread ? 'font-extrabold' : 'font-bold')}>{title}</span>
          <time dateTime={conversation.activityAt} className="shrink-0 text-xs text-muted-foreground tabular">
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
              className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-extrabold text-primary-foreground tabular"
            >
              <span aria-hidden="true">{unread}</span>
              <span className="sr-only">{t('list.unread', { count: unread })}</span>
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
