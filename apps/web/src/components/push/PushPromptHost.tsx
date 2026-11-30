'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/form';
import {
  PUSH_PROMPT_EVENT,
  isPushPromptSnoozed,
  pushSupport,
  snoozePushPrompt,
  type PushPromptReason,
} from '@/lib/push';
import { PushPermissionCard } from './PushPermissionCard';

/**
 * Contextual push offer, mounted once in the private shell. Shows nothing on load: it waits for
 * requestPushPrompt() (after joining a meetup or sending a message) and then only appears if
 * this browser can do push, the user never answered the browser prompt (`default`) and did not
 * pick "Not now" in the last PUSH_PROMPT_SNOOZE_DAYS days. The browser's own permission dialog
 * only opens from the button (a user gesture), never by itself.
 */
export function PushPromptHost() {
  const t = useTranslations('push.prompt');
  const [reason, setReason] = useState<PushPromptReason | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      const detail = (event as CustomEvent<PushPromptReason>).detail;
      if (pushSupport() !== 'supported' || Notification.permission !== 'default' || isPushPromptSnoozed()) return;
      setReason(detail === 'first_message' ? 'first_message' : 'meetup_join');
    };
    window.addEventListener(PUSH_PROMPT_EVENT, onPrompt);
    return () => window.removeEventListener(PUSH_PROMPT_EVENT, onPrompt);
  }, []);

  const later = () => {
    snoozePushPrompt();
    setReason(null);
  };

  return (
    <Modal open={reason !== null} onClose={later} title={t('title')} closeLabel={t('close')}>
      <p className="text-muted-foreground">{reason === 'first_message' ? t('firstMessage') : t('meetupJoin')}</p>
      <PushPermissionCard className="mt-4" headingLevel="h3" onEnabled={() => setReason(null)} />
      <Button variant="ghost" className="mt-3 w-full" onClick={later}>
        {t('later')}
      </Button>
    </Modal>
  );
}
