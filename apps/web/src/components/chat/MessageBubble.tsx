'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Ban, Check, Clock, Copy, MoreHorizontal, Pencil, Reply, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { REACTION_EMOJIS, type ChatMessage, type ChatReplyPreview } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { UserAvatar } from '@/components/people/UserAvatar';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { useDisplayName } from '@/hooks/useDisplayName';
import { useSwipe } from '@/hooks/useSwipe';
import { isEmojiOnly, senderNameClass } from '@/lib/chat';
import { haptic } from '@/lib/haptics';
import { ReactionBar } from './ReactionBar';

/** How long a touch must last to open the message menu. */
export const LONG_PRESS_MS = 500;
/** Swipe distance that replies (px). */
export const SWIPE_REPLY_PX = 60;
/** Two taps closer than this react with the first quick reaction. */
export const DOUBLE_TAP_MS = 300;

export interface MessageBubbleProps {
  message: ChatMessage;
  mine: boolean;
  /** Same sender as the previous bubble: no name, tight top corner on the sender's side. */
  grouped: boolean;
  /** Last bubble of its group: keeps its round bottom corner and (in group chats) the avatar. */
  tail?: boolean;
  /** Group and meetup chats show the sender's name and avatar on others' bubbles. */
  showSender: boolean;
  time: string;
  highlighted?: boolean;
  /** Arrived live (not part of a loaded page): rises in. */
  animate?: boolean;
  onReply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onReact?: (emoji: string, add: boolean) => void;
  onOpenImage?: () => void;
  onQuoteClick?: (messageId: string) => void;
}

/** Bubble colours by side (tokens --chat-*). */
export function bubbleTone(mine: boolean): string {
  return mine ? 'bg-chat-mine text-chat-mine-foreground' : 'bg-chat-other text-chat-other-foreground';
}

/**
 * Corners of a bubble in its group (iMessage, no tail): round 16px everywhere except the
 * sender's side where it touches a neighbour, which goes tight (4px). A lone bubble is fully
 * round; a group reads as one column joined on the sender's side.
 */
export function bubbleShape(mine: boolean, grouped: boolean, last = true): string {
  return cn(
    'rounded-2xl',
    grouped && (mine ? 'rounded-tr-sm' : 'rounded-tl-sm'),
    !last && (mine ? 'rounded-br-sm' : 'rounded-bl-sm')
  );
}

/** Time (+ "edited" and my delivery state) at the bottom right of a bubble. */
export function BubbleMeta({
  time,
  createdAt,
  edited,
  state,
  onPhoto = false,
}: {
  /** Missing while sending (the clock says it). */
  time?: string;
  createdAt?: string;
  edited?: boolean;
  /** Only my messages: sending (clock) or sent (check). */
  state?: 'sending' | 'sent';
  /** Over a photo without caption: a dark pill. */
  onPhoto?: boolean;
}) {
  const t = useTranslations('chat.message');
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap text-[0.6875rem] tabular',
        onPhoto ? 'rounded-full bg-scrim/60 px-1.5 py-0.5 text-scrim-foreground' : 'text-chat-meta'
      )}
    >
      {edited && <span>{t('edited')}</span>}
      {time && (createdAt ? <time dateTime={createdAt}>{time}</time> : <span>{time}</span>)}
      {state === 'sending' && (
        <>
          <Clock className="size-3" aria-hidden="true" />
          <span className="sr-only">{t('sending')}</span>
        </>
      )}
      {state === 'sent' && (
        <>
          <Check className="size-3" aria-hidden="true" />
          <span className="sr-only">{t('sent')}</span>
        </>
      )}
    </span>
  );
}

/**
 * Text with the time floating at the end of its last line (WhatsApp): the meta floats right
 * after the text, so it shares the last line when there is room and drops below when not.
 * `flow-root` keeps the float inside the bubble.
 */
export function BubbleText({ body, meta }: { body: string; meta: ReactNode }) {
  return (
    <p className="flow-root whitespace-pre-wrap break-words">
      {body}
      <span className="relative top-1 float-right ml-2 leading-none">{meta}</span>
    </p>
  );
}

/** Quote of the replied message (tap = scroll to it when loaded), in the quoted person's colour. */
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
  const nameOf = useDisplayName();
  const gone = reply.deleted || reply.hidden;
  const name = reply.sender ? nameOf(reply.sender.name) : t('unknownSender');
  const text = gone ? t('replyGone') : (reply.body ?? (reply.hasImage ? t('photo') : ''));
  const className = cn(
    'mb-1 block w-full rounded-md border-l-[3px] border-current bg-foreground/5 px-2 py-0.5 text-left text-[0.8125rem] leading-snug',
    senderNameClass(reply.sender?.userId)
  );
  const content = (
    <>
      {/* My bubble is a tint: the coloured name would not reach AA on it, so it stays dark. */}
      <span className={cn('block font-bold', mine && 'text-chat-mine-foreground')}>{name}</span>
      <span className={cn('block truncate text-chat-meta', gone && 'italic')}>{text}</span>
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
 * One user message (CHAT_UX.md). Others on the left, mine on the right in a light coral tint.
 * In group chats the first bubble of a group carries the sender's name in their colour and the
 * last one their avatar (24px). Compact and flat: no tail, no shadow, 2px inside a group, 8px between. The time floats at the end of the text; on a photo without
 * caption it sits on the photo. 1–3 emojis go big without a bubble. Reactions overlap the bottom
 * edge. Hidden (blocked sender) and deleted messages are a muted line without actions.
 * Actions (ActionMenu: quick reactions on top, then reply / copy / edit / delete): the "…"
 * button with a mouse or keyboard, long-press on touch, right click. Touch gestures: swipe right
 * to reply, double tap to react with the first quick reaction.
 */
export function MessageBubble({
  message,
  mine,
  grouped,
  tail = true,
  showSender,
  time,
  highlighted = false,
  animate = false,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onOpenImage,
  onQuoteClick,
}: MessageBubbleProps) {
  const t = useTranslations('chat.message');
  const reactionsT = useTranslations('chat.reactions');
  const [menuOpen, setMenuOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef(0);
  const align = mine ? 'end' : 'start';
  const hasActions = Boolean(onReply || onEdit || onDelete || onReact);
  const nameOf = useDisplayName();
  const senderName = message.sender ? nameOf(message.sender.name) : t('unknownSender');
  // Swipe right to reply (WhatsApp / Telegram), touch only.
  const swipe = useSwipe({
    onSwipeRight: onReply
      ? () => {
          haptic('light');
          onReply();
        }
      : undefined,
    threshold: SWIPE_REPLY_PX,
    max: SWIPE_REPLY_PX * 1.3,
    enabled: Boolean(onReply),
  });

  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.body ?? '');
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyError'));
    }
  };

  /** Double tap (touch) toggles the first quick reaction. */
  const onTap = () => {
    if (!onReact) return;
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      const emoji = REACTION_EMOJIS[0];
      const reacted = message.reactions.some((r) => r.emoji === emoji && r.reactedByMe);
      haptic('light');
      onReact(emoji, !reacted);
    } else {
      lastTap.current = now;
    }
  };

  if (message.hidden || message.deletedAt) {
    return (
      <Row align={align} grouped={grouped} data-message-id={message.id}>
        <p
          data-testid={message.hidden ? 'hidden-message' : 'deleted-message'}
          className="inline-flex items-center gap-1.5 rounded-2xl border border-dashed border-border bg-card/80 px-2.5 py-1 text-sm italic text-muted-foreground"
        >
          <Ban className="size-3.5" aria-hidden="true" />
          {message.hidden ? t('hidden') : t('deleted')}
          <span className="not-italic tabular">{time}</span>
        </p>
      </Row>
    );
  }

  const withSender = showSender && !mine;
  const avatar = withSender ? (
    tail ? (
      <UserAvatar name={senderName} sport={null} pathBase={message.sender?.avatarPathBase ?? null} className="size-6 text-[0.625rem]" />
    ) : (
      <span className="w-6 shrink-0" aria-hidden="true" />
    )
  ) : null;

  const emojiOnly = !message.imagePathBase && !message.replyTo && isEmojiOnly(message.body);
  const photoOnly = Boolean(message.imagePathBase) && !message.body;
  const meta = (
    <BubbleMeta
      time={time}
      createdAt={message.createdAt}
      edited={Boolean(message.editedAt)}
      state={mine ? 'sent' : undefined}
      onPhoto={photoOnly}
    />
  );
  const name = withSender && !grouped && (
    <p className={cn('truncate text-xs font-bold leading-5', senderNameClass(message.sender?.userId), message.imagePathBase && 'px-2 pt-1')}>
      {senderName}
    </p>
  );

  const bubble = emojiOnly ? (
    <div data-testid="message-bubble" data-emoji-only="true" className={cn('flex flex-col', mine ? 'items-end' : 'items-start', highlighted && 'ra-flash rounded-2xl')}>
      {name}
      <p className="text-4xl leading-tight">{message.body}</p>
      <span className="rounded-full bg-chat-other/80 px-1.5 py-0.5">{meta}</span>
    </div>
  ) : (
    <div
      data-testid="message-bubble"
      data-last={tail || undefined}
      className={cn(
        'relative min-w-0 text-[0.9375rem] leading-snug',
        bubbleTone(mine),
        bubbleShape(mine, grouped, tail),
        message.imagePathBase ? 'p-0.5' : 'px-2.5 py-1',
        highlighted && 'ra-flash'
      )}
    >
      {name}
      {message.replyTo && (
        <div className={cn(message.imagePathBase && 'px-1.5 pt-1')}>
          <ReplyQuote reply={message.replyTo} mine={mine} onClick={onQuoteClick} />
        </div>
      )}
      {message.imagePathBase && (
        <div className="relative">
          <button type="button" onClick={onOpenImage} aria-label={t('openPhoto')} className="block overflow-hidden rounded-[14px]">
            <ResponsiveImage
              pathBase={message.imagePathBase}
              alt={t('photoAlt', { name: senderName })}
              size="medium"
              sizes="(min-width: 640px) 320px, 70vw"
              className="max-h-80 w-64 max-w-full"
            />
          </button>
          {photoOnly && <span className="pointer-events-none absolute bottom-1.5 right-1.5">{meta}</span>}
        </div>
      )}
      {message.body && (
        <div className={cn(message.imagePathBase && 'px-2 pb-1 pt-1')}>
          <BubbleText body={message.body} meta={meta} />
        </div>
      )}
    </div>
  );

  return (
    <Row align={align} grouped={grouped} data-message-id={message.id} animate={animate}>
      {avatar}
      <div
        className={cn(
          'group relative flex max-w-[80%] touch-pan-y flex-col sm:max-w-[65%] pointer-coarse:select-none [-webkit-touch-callout:none]',
          mine ? 'items-end' : 'items-start',
          !swipe.dragging && 'transition-transform duration-base ease-standard'
        )}
        {...swipe.handlers}
        onPointerUp={(e) => {
          const wasTap = !swipe.dragging && e.pointerType === 'touch';
          swipe.handlers.onPointerUp(e);
          if (wasTap) onTap();
        }}
        style={{ transform: swipe.offset ? `translateX(${swipe.offset}px)` : undefined }}
        onContextMenu={(e) => {
          if (!hasActions) return;
          e.preventDefault();
          setMenuOpen(true);
        }}
        onTouchStart={() => {
          if (!hasActions) return;
          cancelPress();
          pressTimer.current = setTimeout(() => {
            haptic('medium');
            setMenuOpen(true);
          }, LONG_PRESS_MS);
        }}
        onTouchEnd={cancelPress}
        onTouchMove={cancelPress}
        data-swiping={swipe.dragging || undefined}
      >
        {onReply && swipe.offset > 0 && (
          <span
            aria-hidden="true"
            data-testid="swipe-reply-hint"
            style={{ opacity: Math.min(1, swipe.offset / SWIPE_REPLY_PX) }}
            className={cn(
              'absolute -left-10 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-card text-foreground shadow-card transition-transform duration-fast',
              swipe.armed && 'scale-110 bg-primary-soft'
            )}
          >
            <Reply className="size-4" />
          </span>
        )}
        <div className={cn('flex items-center gap-0.5', mine && 'flex-row-reverse')}>
          {bubble}
          {hasActions && (
            <ActionMenu
              open={menuOpen}
              onOpenChange={(open) => {
                cancelPress();
                setMenuOpen(open);
              }}
              title={t('actions')}
              align={mine ? 'end' : 'start'}
              data-testid="message-menu"
              closeLabel={t('close')}
              togglesLabel={reactionsT('picker')}
              toggles={
                onReact
                  ? REACTION_EMOJIS.map((emoji) => ({
                      key: emoji,
                      label: reactionsT('add', { emoji }),
                      content: emoji,
                      pressed: message.reactions.some((r) => r.emoji === emoji && r.reactedByMe),
                      onToggle: (add: boolean) => {
                        haptic('light');
                        onReact(emoji, add);
                      },
                    }))
                  : undefined
              }
              items={[
                ...(onReply ? [{ key: 'reply', label: t('reply'), icon: <Reply />, onSelect: onReply }] : []),
                ...(message.body ? [{ key: 'copy', label: t('copy'), icon: <Copy />, onSelect: () => void copy() }] : []),
                ...(onEdit ? [{ key: 'edit', label: t('edit'), icon: <Pencil />, onSelect: onEdit }] : []),
                ...(onDelete ? [{ key: 'delete', label: t('delete'), icon: <Trash2 />, onSelect: onDelete, destructive: true }] : []),
              ]}
              trigger={
                <button
                  type="button"
                  aria-label={t('actions')}
                  onClick={() => setMenuOpen((open) => !open)}
                  // Touch uses long-press (WhatsApp): the button stays for screen readers and keyboards only.
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity duration-fast hover:bg-muted focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 pointer-coarse:sr-only pointer-coarse:focus-visible:not-sr-only"
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </button>
              }
            />
          )}
        </div>
        <ReactionBar reactions={message.reactions} onToggle={onReact} align={align} overlap />
      </div>
    </Row>
  );
}

function Row({
  align,
  grouped,
  animate = false,
  children,
  ...rest
}: {
  align: 'start' | 'end';
  grouped: boolean;
  animate?: boolean;
  children: ReactNode;
  'data-message-id'?: string;
}) {
  return (
    <div
      {...rest}
      className={cn(
        'flex items-end gap-1.5 px-2 sm:px-3',
        align === 'end' ? 'justify-end' : 'justify-start',
        grouped ? 'pt-0.5' : 'pt-2',
        animate && 'ra-bubble-in'
      )}
    >
      {children}
    </div>
  );
}
