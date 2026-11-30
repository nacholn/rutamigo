'use client';

import { AlertCircle, Clock, RotateCw, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { MESSAGE_MAX_LENGTH } from '@rutamigo/config';
import type { ChatSendError, PendingMessage } from '@/hooks/useChatActions';
import { ReplyQuote } from './MessageBubble';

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
}: {
  item: PendingMessage;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations('chat.message');
  const errorText = useSendErrorText();
  const failed = item.status === 'failed';

  return (
    <div className="flex justify-end px-3 pt-3 sm:px-4" data-testid="pending-message" data-status={item.status}>
      <div className="flex max-w-[85%] flex-col items-end sm:max-w-[70%]">
        <div className={`min-w-0 rounded-2xl rounded-br-md bg-primary px-3 py-2 text-primary-foreground shadow-card ${failed ? '' : 'opacity-70'}`}>
          {item.replyTo && <ReplyQuote reply={item.replyTo} mine />}
          {item.previewUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- local object URL of the picked photo
            <img src={item.previewUrl} alt={t('photo')} className="-mx-1 mb-1 max-h-80 w-64 max-w-full rounded-xl object-cover" />
          )}
          {item.body && <p className="whitespace-pre-wrap break-words">{item.body}</p>}
          {!failed && (
            <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-primary-foreground/80">
              <Clock className="size-3" aria-hidden="true" />
              {t('sending')}
            </p>
          )}
        </div>
        {failed && (
          <div role="alert" className="mt-1 flex flex-wrap items-center justify-end gap-1 text-sm">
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
