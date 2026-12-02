'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowDown, RotateCw } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ChatMessage, ConversationDetail } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { Spinner } from '@/components/ui/form';
import type { PendingMessage } from '@/hooks/useChatActions';
import { canDeleteMessage, canEditMessage, canInteract, compareMessageIds, groupsWithPrevious } from '@/lib/chat';
import { dayKeyOf, formatDayKey, formatMeetupTime, relativeDay } from '@/lib/meetups';
import { MessageBubble } from './MessageBubble';
import { PendingBubble } from './PendingBubble';
import { SystemMessage } from './SystemMessage';

/** Closer than this to the bottom counts as "at the bottom" (sticks to new messages, marks read). */
export const AT_BOTTOM_PX = 48;
/** Closer than this to the top loads older messages. */
export const LOAD_OLDER_PX = 200;

export interface MessageListProps {
  items: readonly ChatMessage[];
  pending: readonly PendingMessage[];
  myId: string | null;
  detail: ConversationDetail;
  timeZone: string;
  status: 'loading' | 'ready' | 'error';
  hasOlder: boolean;
  loadingOlder: boolean;
  olderError: boolean;
  onLoadOlder: () => void;
  onRetryInitial: () => void;
  onAtBottomChange: (atBottom: boolean) => void;
  onReply: (message: ChatMessage) => void;
  onEdit: (message: ChatMessage) => void;
  onDelete: (message: ChatMessage) => void;
  onReact: (message: ChatMessage, emoji: string, add: boolean) => void;
  onOpenImage: (message: ChatMessage) => void;
  onRetryPending: (localId: string) => void;
  onDiscardPending: (localId: string) => void;
}

/**
 * The scrolling thread (role="log": new messages are announced politely). Starts at the bottom,
 * loads older pages near the top keeping the scroll position, sticks to the bottom while you are
 * there and otherwise offers "Go to new messages". Day separators, grouped bubbles, centred
 * system messages, then my pending ones.
 */
export function MessageList(props: MessageListProps) {
  const { items, pending, myId, detail, timeZone, status, hasOlder, loadingOlder, olderError, onLoadOlder, onAtBottomChange } = props;
  const t = useTranslations('chat.thread');
  const common = useTranslations('common');
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const snapshot = useRef<{ height: number; firstId: string | null; lastId: string | null; count: number }>({
    height: 0,
    firstId: null,
    lastId: null,
    count: 0,
  });
  const [showJump, setShowJump] = useState(false);
  const [newCount, setNewCount] = useState(0);
  /** Last id of the first page: anything newer arrived live and rises in. */
  const liveFrom = useRef<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const scrollToBottom = useCallback(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setShowJump(false);
    setNewCount(0);
    onAtBottomChange(true);
  }, [onAtBottomChange]);

  // Keep the reading position when older messages are prepended; follow new ones at the bottom.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const before = snapshot.current;
    const firstId = items[0]?.id ?? null;
    const lastId = items[items.length - 1]?.id ?? null;
    const count = items.length + pending.length;
    if (before.count === 0 && count > 0) {
      el.scrollTop = el.scrollHeight;
      liveFrom.current ??= lastId;
    } else if (firstId && before.firstId && compareMessageIds(firstId, before.firstId) < 0) {
      el.scrollTop += el.scrollHeight - before.height;
    } else if (count > before.count || (lastId && lastId !== before.lastId)) {
      const last = items[items.length - 1];
      const mineArrived = pending.length > 0 || (last && last.sender?.userId === myId);
      if (atBottom.current || mineArrived) el.scrollTop = el.scrollHeight;
      else {
        setShowJump(true);
        setNewCount((n) => n + Math.max(1, count - before.count));
      }
    }
    snapshot.current = { height: el.scrollHeight, firstId, lastId, count };
  }, [items, pending, myId]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < AT_BOTTOM_PX;
    if (bottom !== atBottom.current) {
      atBottom.current = bottom;
      onAtBottomChange(bottom);
    }
    if (bottom) {
      setShowJump(false);
      setNewCount(0);
    }
    if (el.scrollTop < LOAD_OLDER_PX && hasOlder && !loadingOlder && !olderError) onLoadOlder();
  };

  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 2000);
    return () => clearTimeout(timer);
  }, [highlightId]);

  const jumpTo = (messageId: string) => {
    const target = ref.current?.querySelector<HTMLElement>(`[data-message-id="${messageId.replace(/[^0-9]/g, '')}"]`);
    if (!target) {
      toast.info(t('quoteNotLoaded'));
      return;
    }
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    setHighlightId(messageId);
  };

  // My pending bubbles join my last sent one (same group, same tight corners).
  const lastItem = items[items.length - 1];
  const followsMine =
    Boolean(lastItem) && lastItem.kind !== 'system' && !lastItem.hidden && !lastItem.deletedAt && lastItem.sender?.userId === myId;
  const dayLabel = (day: string) => {
    const relative = relativeDay(day, timeZone);
    if (relative === 'today') return t('today');
    if (relative === 'yesterday') return t('yesterday');
    return formatDayKey(day, locale);
  };

  return (
    <div className="ra-chat-wallpaper relative min-h-0 flex-1" style={wallpaperStyle(detail)} data-testid="chat-wallpaper">
      <div
        ref={ref}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label={t('log')}
        aria-busy={status === 'loading' || loadingOlder || undefined}
        tabIndex={0}
        className="h-full overflow-y-auto overscroll-contain pb-2 focus-visible:ring-inset"
      >
        <div className="mx-auto max-w-3xl">
          {status === 'loading' && <Spinner label={common('loading')} />}
          {status === 'error' && (
            <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="font-semibold text-destructive">{t('error')}</p>
              <button type="button" onClick={props.onRetryInitial} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input bg-card px-5 font-bold">
                <RotateCw className="size-4" aria-hidden="true" />
                {common('retry')}
              </button>
            </div>
          )}
          {status === 'ready' && (
            <>
              <div className="flex justify-center px-4 pt-3">
                {hasOlder ? (
                  <button
                    type="button"
                    onClick={onLoadOlder}
                    disabled={loadingOlder}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-60"
                  >
                    {olderError && <RotateCw className="size-4" aria-hidden="true" />}
                    {loadingOlder ? t('loadingOlder') : olderError ? `${t('olderError')} ${common('retry')}` : t('loadOlder')}
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">{items.length ? t('start') : t('empty')}</p>
                )}
              </div>
              {items.map((message, index) => {
                const previous = items[index - 1];
                const next = items[index + 1];
                const day = dayKeyOf(message.createdAt, timeZone);
                const newDay = !previous || dayKeyOf(previous.createdAt, timeZone) !== day;
                // My pending bubbles follow the last message: it is not the end of my group then.
                const tail = next ? !groupsWithPrevious(message, next, timeZone) : !(pending.length > 0 && followsMine);
                const live = liveFrom.current !== null && compareMessageIds(message.id, liveFrom.current) > 0;
                return (
                  <Fragment key={message.id}>
                    {newDay && (
                      <div className="flex justify-center px-4 pb-1 pt-3" role="separator" aria-label={dayLabel(day)}>
                        <span className="rounded-full bg-card/90 px-2.5 py-0.5 text-xs font-bold text-muted-foreground">{dayLabel(day)}</span>
                      </div>
                    )}
                    {message.kind === 'system' ? (
                      <SystemMessage message={message} />
                    ) : (
                      <ThreadBubble {...props} message={message} grouped={!newDay && groupsWithPrevious(previous, message, timeZone)} tail={tail} animate={live} highlighted={highlightId === message.id} onQuoteClick={jumpTo} locale={locale} detail={detail} />
                    )}
                  </Fragment>
                );
              })}
              {pending.map((item, index) => (
                <PendingBubble
                  key={item.localId}
                  item={item}
                  grouped={index > 0 || followsMine}
                  last={index === pending.length - 1}
                  onRetry={() => props.onRetryPending(item.localId)}
                  onDiscard={() => props.onDiscardPending(item.localId)}
                />
              ))}
            </>
          )}
        </div>
      </div>
      {showJump && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label={t('jumpToLatest')}
          title={t('jumpToLatest')}
          className="press ra-bubble-in absolute bottom-3 right-4 inline-flex size-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-raised hover:bg-muted"
        >
          <ArrowDown className="size-5" aria-hidden="true" />
          {newCount > 0 && (
            <span
              className="absolute -top-2 left-1/2 inline-flex h-5 min-w-5 -translate-x-1/2 items-center justify-center rounded-full bg-primary px-1 text-xs font-extrabold text-primary-foreground tabular"
              data-testid="jump-count"
            >
              <span aria-hidden="true">{newCount > 99 ? '99+' : newCount}</span>
              <span className="sr-only">{t('newCount', { count: newCount })}</span>
            </span>
          )}
        </button>
      )}
    </div>
  );
}

/** The wallpaper takes the meetup's sport colour; DMs and groups use the neutral one. */
function wallpaperStyle(detail: ConversationDetail): CSSProperties | undefined {
  const sport = detail.kind === 'meetup' ? detail.meetup?.sport : null;
  return sport ? ({ '--ra-pattern-color': `var(--sport-${sport})` } as CSSProperties) : undefined;
}

function ThreadBubble({
  message,
  grouped,
  tail,
  animate,
  highlighted,
  onQuoteClick,
  locale,
  myId,
  detail,
  timeZone,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onOpenImage,
}: MessageListProps & {
  message: ChatMessage;
  grouped: boolean;
  tail: boolean;
  animate: boolean;
  highlighted: boolean;
  onQuoteClick: (id: string) => void;
  locale: string;
}) {
  const mine = Boolean(myId) && message.sender?.userId === myId;
  const interact = canInteract(message, detail);
  return (
    <MessageBubble
      message={message}
      mine={mine}
      grouped={grouped}
      tail={tail}
      animate={animate}
      showSender={detail.kind !== 'dm'}
      time={formatMeetupTime(message.createdAt, locale, timeZone)}
      highlighted={highlighted}
      onQuoteClick={onQuoteClick}
      onReply={interact ? () => onReply(message) : undefined}
      onReact={interact ? (emoji, add) => onReact(message, emoji, add) : undefined}
      onEdit={canEditMessage(message, myId, detail) ? () => onEdit(message) : undefined}
      onDelete={canDeleteMessage(message, myId, detail) ? () => onDelete(message) : undefined}
      onOpenImage={() => onOpenImage(message)}
    />
  );
}
