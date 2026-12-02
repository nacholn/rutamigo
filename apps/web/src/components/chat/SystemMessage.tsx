'use client';

import { useTranslations } from 'next-intl';
import type { ChatMessage } from '@rutamigo/config';
import type { ChatTranslator } from './ConversationRow';

/** The sentence of a system message (member_joined / member_left / meetup_cancelled / meetup_reactivated). */
export function systemMessageText(t: ChatTranslator, message: ChatMessage): string {
  if (message.hidden) return t('system.hidden');
  const name = message.subject?.name ?? t('system.someone');
  switch (message.systemCode) {
    case 'member_joined':
      return t('system.member_joined', { name });
    case 'member_left':
      return t('system.member_left', { name });
    case 'meetup_cancelled': {
      const reason = typeof message.data?.reason === 'string' ? message.data.reason.trim() : '';
      return reason ? t('system.meetup_cancelledReason', { reason }) : t('system.meetup_cancelled');
    }
    case 'meetup_reactivated':
      return t('system.meetup_reactivated');
    default:
      return message.body ?? '';
  }
}

/** Centred, no bubble, no actions. */
export function SystemMessage({ message }: { message: ChatMessage }) {
  const t = useTranslations('chat');
  return (
    <div className="flex justify-center px-4 py-1.5" data-testid="system-message">
      <p className="max-w-xl rounded-full bg-card/90 px-3 py-0.5 text-center text-xs font-semibold text-muted-foreground">
        {systemMessageText(t, message)}
      </p>
    </div>
  );
}
