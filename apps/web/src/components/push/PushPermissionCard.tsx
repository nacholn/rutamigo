'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { cn, toast } from '@rutamigo/ui';
import { Button } from '@/components/ui/form';
import { usePushSubscription } from '@/hooks/usePushSubscription';

/**
 * "Notifications on this device" (Block 7b): explains and drives this browser's Web Push.
 * States: unsupported / needs_install (iOS outside the installed app) / denied (how to unblock)
 * / default or granted (enable button) / subscribed (disable button). Renders nothing while
 * loading or when push is not configured in this build.
 *
 * Shown from the notification settings and, contextually, by PushPromptHost; never on first
 * load. `onEnabled` lets the prompt close itself.
 */
export function PushPermissionCard({
  className,
  onEnabled,
  headingLevel = 'h2',
}: {
  className?: string;
  onEnabled?: () => void;
  headingLevel?: 'h2' | 'h3';
}) {
  const t = useTranslations('push.card');
  const errors = useTranslations('push.errors');
  const { state, busy, subscribe, unsubscribe } = usePushSubscription();
  const titleId = useId();

  if (state === 'loading' || state === 'unconfigured') return null;

  const Heading = headingLevel;
  const enable = async () => {
    const result = await subscribe();
    if (result === 'ok') {
      toast.success(t('enabledToast'));
      onEnabled?.();
    } else if (result === 'error') {
      toast.error(errors('subscribe'));
    }
  };
  const disable = async () => {
    const result = await unsubscribe();
    if (result === 'ok') toast.success(t('disabledToast'));
    else toast.error(errors('unsubscribe'));
  };

  const Icon = state === 'subscribed' ? BellRing : state === 'denied' || state === 'unsupported' ? BellOff : Bell;

  return (
    <section
      data-push-state={state}
      aria-labelledby={titleId}
      className={cn('rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6', className)}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full',
            state === 'subscribed' ? 'bg-success-soft text-success' : 'bg-secondary-soft text-foreground'
          )}
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <Heading id={titleId} className="text-lg font-extrabold">
            {state === 'denied' ? t('deniedTitle') : t('title')}
          </Heading>
          <p className="mt-1 text-sm text-muted-foreground">
            {state === 'subscribed'
              ? t('enabled')
              : state === 'denied'
                ? t('denied')
                : state === 'unsupported'
                  ? t('unsupported')
                  : state === 'needs_install'
                    ? t('needsInstall')
                    : t('body')}
          </p>
          {(state === 'default' || state === 'granted') && (
            <Button variant="sun" className="mt-4 w-full sm:w-auto" loading={busy} onClick={() => void enable()}>
              {t('enable')}
            </Button>
          )}
          {state === 'subscribed' && (
            <Button variant="outline" className="mt-4 w-full sm:w-auto" loading={busy} onClick={() => void disable()}>
              {t('disable')}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
