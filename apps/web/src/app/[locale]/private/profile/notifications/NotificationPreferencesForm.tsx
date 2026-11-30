'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  parseNotificationPreferencesPatch,
  type NotificationPreferences,
  type NotificationType,
} from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { PushPermissionCard } from '@/components/push/PushPermissionCard';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { Alert, Button } from '@/components/ui/form';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { privateApi } from '@/lib/api';
import {
  EDITABLE_NOTIFICATION_CHANNELS,
  preferencesErrorType,
  preferencesPatch,
  visibleNotificationCategories,
} from '@/lib/notifications';

const FORM_ID = 'notification-preferences-form';

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; saved: NotificationPreferences };

/**
 * /private/profile/notifications: one row per type, grouped by category (empty ones hidden),
 * with In-app and Push switches, plus "Enable notifications on this device" (PushPermissionCard).
 * Email is hidden until something sends it. Explicit Save in the
 * subfooter sends only what changed (PATCH partial); leaving with changes asks first.
 */
export function NotificationPreferencesForm() {
  const t = useTranslations('notifications.preferences');
  const locale = useLocale();
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    const res = await privateApi<NotificationPreferences>('/api/private/notification-preferences');
    setState(res.ok ? { status: 'ready', saved: res.data } : { status: 'error' });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('title')} backFallbackHref={`/${locale}/private/profile`} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
      <div className="mt-6">
        {state.status === 'loading' && <ListSkeleton count={3} />}
        {state.status === 'error' && <ListErrorState title={t('loadError')} onRetry={() => void load()} />}
        {state.status === 'ready' && (
          <PreferencesEditor saved={state.saved} onSaved={(saved) => setState({ status: 'ready', saved })} />
        )}
      </div>
    </div>
  );
}

function PreferencesEditor({
  saved,
  onSaved,
}: {
  saved: NotificationPreferences;
  onSaved: (saved: NotificationPreferences) => void;
}) {
  const t = useTranslations('notifications.preferences');
  const [draft, setDraft] = useState<NotificationPreferences>(saved);
  const [saving, setSaving] = useState(false);
  const [errorType, setErrorType] = useState<NotificationType | null>(null);

  const patch = preferencesPatch(saved, draft);
  const dirty = Object.keys(patch).length > 0;
  useUnsavedChanges(dirty);

  const toggle = (type: NotificationType, channel: (typeof EDITABLE_NOTIFICATION_CHANNELS)[number]) => {
    setDraft((current) => ({ ...current, [type]: { ...current[type], [channel]: !current[type][channel] } }));
    if (errorType === type) setErrorType(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorType(null);
    if (!dirty) return;
    const parsed = parseNotificationPreferencesPatch(patch);
    if (!parsed.ok) {
      setErrorType(preferencesErrorType(parsed));
      return;
    }
    setSaving(true);
    const res = await privateApi<NotificationPreferences>('/api/private/notification-preferences', {
      method: 'PATCH',
      json: parsed.value,
    });
    setSaving(false);
    if (!res.ok) {
      const type = res.status === 400 ? preferencesErrorType(res.details) : null;
      if (type) setErrorType(type);
      else toast.error(t('errors.save'));
      return;
    }
    // The form takes what the server stored, so it is clean again.
    setDraft(res.data);
    onSaved(res.data);
    toast.success(t('saved'));
  };

  return (
    <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="space-y-6">
      <div className="space-y-2">
        {/* Push works on the devices where it is enabled (Block 7b); the switches pick the types. */}
        <PushPermissionCard />
        <Alert tone="info">{t('pushNote')}</Alert>
        <p className="text-sm text-muted-foreground">{t('emailNote')}</p>
      </div>

      {visibleNotificationCategories().map((category) => (
        <section
          key={category.id}
          aria-labelledby={`prefs-${category.id}`}
          className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6"
        >
          <div className="flex items-end gap-2">
            <h2 id={`prefs-${category.id}`} className="min-w-0 flex-1 text-lg font-extrabold">
              {t(`categories.${category.id}`)}
            </h2>
            {EDITABLE_NOTIFICATION_CHANNELS.map((channel) => (
              <span
                key={channel}
                aria-hidden="true"
                className="w-16 shrink-0 text-center text-xs font-bold uppercase tracking-wide text-muted-foreground"
              >
                {t(`channels.${channel}`)}
              </span>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-border">
            {category.types.map((type) => {
              const invalid = errorType === type;
              return (
                <li key={type} className="py-2">
                  <div className="flex min-h-12 items-center gap-2">
                    <span id={`pref-${type}`} className="min-w-0 flex-1 font-semibold">
                      {t(`types.${type}`)}
                    </span>
                    {EDITABLE_NOTIFICATION_CHANNELS.map((channel) => (
                      <span key={channel} className="flex w-16 shrink-0 justify-center">
                        <Switch
                          checked={draft[type][channel]}
                          onChange={() => toggle(type, channel)}
                          label={t('toggle', { channel: t(`channels.${channel}`), type: t(`types.${type}`) })}
                          invalid={invalid}
                        />
                      </span>
                    ))}
                  </div>
                  {invalid && (
                    <p role="alert" className="mt-1 text-sm font-semibold text-destructive">
                      {t('errors.field')}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <PageSubfooter>
        <p className="mr-auto hidden text-sm font-semibold text-muted-foreground sm:block" aria-live="polite">
          {dirty ? t('unsaved') : ''}
        </p>
        <Button type="submit" form={FORM_ID} variant="sun" loading={saving} className="w-full sm:w-auto">
          {t('save')}
        </Button>
      </PageSubfooter>
    </form>
  );
}

/** A checkbox drawn as a switch, 44px tap target. */
function Switch({
  checked,
  onChange,
  label,
  invalid,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  invalid?: boolean;
}) {
  return (
    <label className="relative inline-flex size-11 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        aria-invalid={invalid || undefined}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          'relative h-6 w-10 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring',
          checked ? 'bg-primary' : 'bg-input',
          invalid && 'ring-2 ring-destructive'
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-5 rounded-full bg-card shadow-card transition-transform',
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          )}
        />
      </span>
    </label>
  );
}
