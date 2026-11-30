'use client';

import { Reply, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ChatReplyPreview } from '@rutamigo/config';

/** The "replying to" strip above the composer. */
export function ReplyChip({ reply, onCancel }: { reply: ChatReplyPreview; onCancel: () => void }) {
  const t = useTranslations('chat');
  const name = reply.sender?.name ?? t('message.unknownSender');
  const text = reply.body ?? (reply.hasImage ? t('message.photo') : '');
  return (
    <div className="flex items-center gap-2 border-l-4 border-secondary bg-secondary-soft px-3 py-1.5" data-testid="reply-chip">
      <Reply className="size-4 shrink-0 text-secondary" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="block font-bold text-secondary">{t('composer.replyingTo', { name })}</span>
        <span className="block truncate text-foreground">{text}</span>
      </p>
      <button
        type="button"
        onClick={onCancel}
        aria-label={t('composer.cancelReply')}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-card"
      >
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
