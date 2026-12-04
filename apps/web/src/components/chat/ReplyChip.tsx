'use client';

import { Reply, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ChatReplyPreview } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { IconButton } from '@/components/ui/IconButton';
import { useDisplayName } from '@/hooks/useDisplayName';
import { senderNameClass } from '@/lib/chat';

/** The "replying to" strip of the composer card, in the quoted person's colour. */
export function ReplyChip({ reply, onCancel }: { reply: ChatReplyPreview; onCancel: () => void }) {
  const t = useTranslations('chat');
  const nameOf = useDisplayName();
  const name = reply.sender ? nameOf(reply.sender.name) : t('message.unknownSender');
  const text = reply.body ?? (reply.hasImage ? t('message.photo') : '');
  const tone = senderNameClass(reply.sender?.userId);
  return (
    <div className={cn('flex items-center gap-2 border-l-4 border-current py-1 pl-3 pr-1', tone)} data-testid="reply-chip">
      <Reply className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="block font-bold">{t('composer.replyingTo', { name })}</span>
        <span className="block truncate text-muted-foreground">{text}</span>
      </p>
      <IconButton label={t('composer.cancelReply')} icon={<X />} onClick={onCancel} className="text-foreground" />
    </div>
  );
}
