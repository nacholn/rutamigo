'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageCircleOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ListEmptyState } from '@/components/ui/ListGrid';
import { Spinner, buttonClass } from '@/components/ui/form';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { chatListPath, chatThreadPath, type ChatTarget } from '@/lib/chat';
import { findConversationOf, resolveDm } from '@/lib/chat-api';

const KNOWN_ERRORS = ['not_friends', 'user_not_available', 'no_profile', 'conversation_not_found', 'network'] as const;

/**
 * /private/chat?user= | ?group= | ?meetup= (profile "Message", group and meetup "Chat"): finds
 * or opens the conversation and replaces the URL with its thread. DM → POST /conversations/dm;
 * group / meetup → the conversation list filtered by kind (their endpoints do not expose the
 * conversation id). Failures explain why (not friends, not a member…).
 */
export function ChatResolver({ target }: { target: ChatTarget }) {
  const t = useTranslations('chat.open');
  const locale = useLocale();
  const router = useGuardedRouter();
  const [error, setError] = useState<string | null>(null);
  const key = target.kind === 'dm' ? target.userId : target.kind === 'group' ? target.groupId : target.meetupId;

  useEffect(() => {
    let active = true;
    setError(null);
    const run =
      target.kind === 'dm' ? resolveDm(target.userId) : findConversationOf(target.kind, key);
    void run.then((result) => {
      if (!active) return;
      if (result.ok) router.replace(chatThreadPath(locale, result.conversationId));
      else setError(result.reason);
    });
    return () => {
      active = false;
    };
    // `target` is rebuilt on every render; `kind` + `key` identify it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.kind, key, locale, router]);

  if (!error) return <Spinner label={t('opening')} />;
  const known = (KNOWN_ERRORS as readonly string[]).includes(error) ? error : 'generic';
  return (
    <div role="alert" className="mx-auto max-w-2xl">
      <ListEmptyState
        icon={<MessageCircleOff />}
        title={t('title')}
        body={t(`errors.${known}`)}
        action={
          <Link href={chatListPath(locale)} className={buttonClass('sun')}>
            {t('backToList')}
          </Link>
        }
      />
    </div>
  );
}
