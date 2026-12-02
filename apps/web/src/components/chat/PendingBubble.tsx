'use client';

import { AlertCircle, RotateCw, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { MESSAGE_MAX_LENGTH } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import type { ChatSendError, PendingMessage } from '@/hooks/useChatActions';
import { BubbleMeta, BubbleText, ReplyQuote, bubbleShape, bubbleTone } from './MessageBubble';

/** The translated text of a send failure. */
export function useSendErrorText(): (error: ChatSendError | null) => string {
  const t = useTranslations('chat.errors');
  const images = useTranslations('images.errors');
  return (error) => {
    if (!error) return t('generic');
    switch (error.key) {
      case 'rateLimited':
        return t('rateLimited', { seconds: error.seconds });
      case 'readOnly':
        return t('readOnly');
      case 'tooLong':
        return t('tooLong', { max: MESSAGE_MAX_LENGTH });
      case 'replyGone':
        return t('replyGone');
      case 'image':
        return images(error.image.key, error.image.values);
      case 'network':
        return t('network');
      default:
        return t('generic');
    }
  };
}

/** My message on its way: dimmed while sending; failed → reason + Retry / Discard. */
export function PendingBubble({
  item,
  onRetry,
  onDiscard,
  grouped = false,
  last = true,
}: {
  item: PendingMessage;
  /** Follows another of my bubbles (sent or pending): 2px gap and a tight top corner. */
  grouped?: boolean;
  /** Last of my group: round bottom corner. */
  last?: boolean;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations('chat.message');
  const errorText = useSendErrorText();
  const failed = item.status === 'failed';

  return (
    <div
      className={cn('ra-bubble-in flex justify-end px-2 sm:px-3', grouped ? 'pt-0.5' : 'pt-2')}
      data-testid="pending-message"
      data-status={item.status}
    >
      <div className="flex max-w-[80%] flex-col items-end sm:max-w-[65%]">
        <div
          className={cn(
            'relative min-w-0 text-[0.9375rem] leading-snug',
            bubbleTone(true),
            bubbleShape(true, grouped, last || failed),
            item.previewUrl ? 'p-0.5' : 'px-2.5 py-1',
            failed && 'ring-2 ring-destructive'
          )}
        >
          {item.replyTo && <ReplyQuote reply={item.replyTo} mine />}
          {item.previewUrl && (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- local object URL of the picked photo */}
              <img src={item.previewUrl} alt={t('photo')} className="max-h-80 w-64 max-w-full rounded-[14px] object-cover" />
              {!item.body && !failed && (
                <span className="pointer-events-none absolute bottom-1.5 right-1.5">
                  <BubbleMeta state="sending" onPhoto />
                </span>
              )}
            </div>
          )}
          {item.body && (
            <div className={cn(item.previewUrl && 'px-2 pb-1 pt-1')}>
              {failed ? (
                <p className="whitespace-pre-wrap break-words">{item.body}</p>
              ) : (
                <BubbleText body={item.body} meta={<BubbleMeta state="sending" />} />
              )}
            </div>
          )}
        </div>
        {failed && (
          <div role="alert" className="mt-0.5 flex flex-wrap items-center justify-end gap-1 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-destructive">
              <AlertCircle className="size-4" aria-hidden="true" />
              {t('failed')}: {errorText(item.error)}
            </span>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 font-bold text-foreground hover:bg-muted"
            >
              <RotateCw className="size-4" aria-hidden="true" />
              {t('retry')}
            </button>
            <button
              type="button"
              onClick={onDiscard}
              className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 font-bold text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" aria-hidden="true" />
              {t('discard')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
