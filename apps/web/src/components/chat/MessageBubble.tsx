'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Ban, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ChatMessage, ChatReplyPreview } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { UserAvatar } from '@/components/people/UserAvatar';
import { ReactionBar } from './ReactionBar';
import { MessageMenu } from './MessageMenu';

/** How long a touch must last to open the message menu. */
export const LONG_PRESS_MS = 500;

export interface MessageBubbleProps {
  message: ChatMessage;
  mine: boolean;
  /** Same sender as the previous bubble: no name or avatar. */
  grouped: boolean;
  /** Group and meetup chats show the sender's name and avatar on others' bubbles. */
  showSender: boolean;
  time: string;
  highlighted?: boolean;
  onReply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onReact?: (emoji: string, add: boolean) => void;
  onOpenImage?: () => void;
  onQuoteClick?: (messageId: string) => void;
}

/** Quote of the replied message (tap = scroll to it when loaded). */
export function ReplyQuote({
  reply,
  mine,
  onClick,
}: {
  reply: ChatReplyPreview;
  mine: boolean;
  onClick?: (messageId: string) => void;
}) {
  const t = useTranslations('chat.message');
  const gone = reply.deleted || reply.hidden;
  const name = reply.sender?.name ?? t('unknownSender');
  const text = gone ? t('replyGone') : (reply.body ?? (reply.hasImage ? t('photo') : ''));
  const className = cn(
    'mb-1 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-sm',
    mine ? 'border-primary-foreground/70 bg-primary-foreground/15' : 'border-secondary bg-secondary-soft'
  );
  const content = (
    <>
      <span className={cn('block font-bold', !mine && 'text-secondary')}>{name}</span>
      <span className={cn('block truncate', gone && 'italic')}>{text}</span>
    </>
  );
  if (gone || !onClick) return <div className={className}>{content}</div>;
  return (
    <button type="button" className={className} onClick={() => onClick(reply.id)} aria-label={t('replyTo', { name })}>
      {content}
    </button>
  );
}

/**
 * One user message. Others on the left (with name and avatar in group chats), mine on the
 * right in primary. Hidden (blocked sender) and deleted messages are a muted line without
 * actions. Actions: "…" button (hover / focus on desktop, always on touch), long-press and
 * right click open MessageMenu.
 */
export function MessageBubble({
  message,
  mine,
  grouped,
  showSender,
  time,
  highlighted = false,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onOpenImage,
  onQuoteClick,
}: MessageBubbleProps) {
  const t = useTranslations('chat.message');
  const [menuOpen, setMenuOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const align = mine ? 'end' : 'start';
  const hasActions = Boolean(onReply || onEdit || onDelete || onReact);
  const senderName = message.sender?.name ?? t('unknownSender');

  const closeMenu = () => {
    setMenuOpen(false);
    triggerRef.current?.focus();
  };
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  if (message.hidden || message.deletedAt) {
    return (
      <Row align={align} grouped={grouped} data-message-id={message.id}>
        <p
          data-testid={message.hidden ? 'hidden-message' : 'deleted-message'}
          className="inline-flex items-center gap-2 rounded-2xl border border-dashed border-border px-3 py-2 text-sm italic text-muted-foreground"
        >
          <Ban className="size-4" aria-hidden="true" />
          {message.hidden ? t('hidden') : t('deleted')}
          <span className="not-italic tabular">{time}</span>
        </p>
      </Row>
    );
  }

  const avatar =
    showSender && !mine ? (
      grouped ? (
        <span className="size-8 shrink-0" aria-hidden="true" />
      ) : (
        <UserAvatar name={senderName} sport={null} pathBase={message.sender?.avatarPathBase ?? null} className="size-8 text-xs" />
      )
    ) : null;

  return (
    <Row align={align} grouped={grouped} data-message-id={message.id}>
      {avatar}
      <div
        className={cn('group relative flex max-w-[85%] flex-col sm:max-w-[70%]', mine ? 'items-end' : 'items-start')}
        onContextMenu={(e) => {
          if (!hasActions) return;
          e.preventDefault();
          setMenuOpen(true);
        }}
        onTouchStart={() => {
          if (!hasActions) return;
          cancelPress();
          pressTimer.current = setTimeout(() => setMenuOpen(true), LONG_PRESS_MS);
        }}
        onTouchEnd={cancelPress}
        onTouchMove={cancelPress}
      >
        {showSender && !mine && !grouped && <p className="mb-0.5 px-1 text-xs font-bold text-muted-foreground">{senderName}</p>}
        <div className={cn('flex items-center gap-1', mine && 'flex-row-reverse')}>
          <div
            data-testid="message-bubble"
            className={cn(
              'min-w-0 rounded-2xl px-3 py-2 shadow-card transition-shadow',
              mine ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md bg-card text-card-foreground',
              highlighted && 'ring-4 ring-sun'
            )}
          >
            {message.replyTo && <ReplyQuote reply={message.replyTo} mine={mine} onClick={onQuoteClick} />}
            {message.imagePathBase && (
              <button
                type="button"
                onClick={onOpenImage}
                aria-label={t('openPhoto')}
                className="-mx-1 mb-1 block overflow-hidden rounded-xl"
              >
                <ResponsiveImage
                  pathBase={message.imagePathBase}
                  alt={t('photoAlt', { name: senderName })}
                  size="medium"
                  sizes="(min-width: 640px) 320px, 70vw"
                  className="max-h-80 w-64 max-w-full"
                />
              </button>
            )}
            {message.body && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
            <p className={cn('mt-0.5 text-right text-xs tabular', mine ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
              {message.editedAt && <span className="mr-1">{t('edited')}</span>}
              <time dateTime={message.createdAt}>{time}</time>
            </p>
          </div>
          {hasActions && (
            <button
              ref={triggerRef}
              type="button"
              aria-label={t('actions')}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-muted focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
            >
              <MoreHorizontal className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <ReactionBar reactions={message.reactions} onToggle={onReact} align={align} />
        {menuOpen && (
          <MessageMenu
            onClose={closeMenu}
            mine={new Set(message.reactions.filter((r) => r.reactedByMe).map((r) => r.emoji))}
            onReact={onReact}
            onReply={onReply}
            onEdit={onEdit}
            onDelete={onDelete}
            align={align}
          />
        )}
      </div>
    </Row>
  );
}

function Row({
  align,
  grouped,
  children,
  ...rest
}: {
  align: 'start' | 'end';
  grouped: boolean;
  children: ReactNode;
  'data-message-id'?: string;
}) {
  return (
    <div
      {...rest}
      className={cn('flex items-end gap-2 px-3 sm:px-4', align === 'end' ? 'justify-end' : 'justify-start', grouped ? 'pt-0.5' : 'pt-3')}
    >
      {children}
    </div>
  );
}
