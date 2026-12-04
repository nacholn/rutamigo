'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ACTIVITY_VISIBILITIES,
  FRIEND_REQUEST_POLICIES,
  PROFILE_VISIBILITIES,
  type PrivacySettings,
} from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { Switch } from '@/components/ui/Switch';
import { privateApi } from '@/lib/api';

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; settings: PrivacySettings };

type ChoiceField = 'profileVisibility' | 'activityVisibility' | 'friendRequestsFrom';

const CHOICES: { field: ChoiceField; options: readonly string[] }[] = [
  { field: 'profileVisibility', options: PROFILE_VISIBILITIES },
  { field: 'activityVisibility', options: ACTIVITY_VISIBILITIES },
  { field: 'friendRequestsFrom', options: FRIEND_REQUEST_POLICIES },
];

/**
 * /private/settings/privacy (docs/features/FEATURE_PRIVACY.md, "Web"). Four settings that save
 * on change, like the theme: the control moves at once, PATCH sends only that field, and on
 * error it goes back to what it was with a toast. A control is disabled while its save is in
 * flight.
 */
export function PrivacySettingsForm() {
  const t = useTranslations('privacy');
  const common = useTranslations('common');
  const locale = useLocale();
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    const res = await privateApi<PrivacySettings>('/api/private/me/privacy');
    setState(res.ok ? { status: 'ready', settings: res.data } : { status: 'error' });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('title')} backFallbackHref={`/${locale}/private/settings`} backLabel={common('back')} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
      <div className="mt-6">
        {state.status === 'loading' && <ListSkeleton count={4} />}
        {state.status === 'error' && <ListErrorState title={t('loadError')} onRetry={() => void load()} />}
        {state.status === 'ready' && <PrivacyEditor initial={state.settings} />}
      </div>
    </div>
  );
}

function PrivacyEditor({ initial }: { initial: PrivacySettings }) {
  const t = useTranslations('privacy');
  const [settings, setSettings] = useState<PrivacySettings>(initial);
  const [pending, setPending] = useState<Partial<Record<keyof PrivacySettings, boolean>>>({});

  const save = async <K extends keyof PrivacySettings>(field: K, value: PrivacySettings[K]) => {
    const previous = settings[field];
    if (previous === value || pending[field]) return;
    setSettings((current) => ({ ...current, [field]: value }));
    setPending((current) => ({ ...current, [field]: true }));
    const res = await privateApi<PrivacySettings>('/api/private/me/privacy', {
      method: 'PATCH',
      json: { [field]: value },
    });
    setPending((current) => ({ ...current, [field]: false }));
    if (!res.ok) {
      // Only this field goes back: another one may have been saved meanwhile.
      setSettings((current) => ({ ...current, [field]: previous }));
      toast.error(t('error'));
      return;
    }
    setSettings((current) => ({ ...current, [field]: res.data[field] }));
    toast.success(t('saved'));
  };

  const [profileChoice, activityChoice, requestsChoice] = CHOICES;

  return (
    <div className="space-y-6">
      <ChoiceCard
        field={profileChoice.field}
        options={profileChoice.options}
        value={settings.profileVisibility}
        disabled={Boolean(pending.profileVisibility)}
        onChange={(value) => void save('profileVisibility', value as PrivacySettings['profileVisibility'])}
      />

      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="privacy-showInPeople" className="text-lg font-extrabold">
              {t('showInPeople.title')}
            </h2>
            <p id="privacy-showInPeople-description" className="mt-1 text-sm text-muted-foreground">
              {t('showInPeople.description')}
            </p>
          </div>
          <Switch
            checked={settings.showInPeople}
            onChange={() => void save('showInPeople', !settings.showInPeople)}
            label={t('showInPeople.title')}
            describedBy="privacy-showInPeople-description"
            disabled={Boolean(pending.showInPeople)}
          />
        </div>
      </section>

      <ChoiceCard
        field={activityChoice.field}
        options={activityChoice.options}
        value={settings.activityVisibility}
        disabled={Boolean(pending.activityVisibility)}
        onChange={(value) => void save('activityVisibility', value as PrivacySettings['activityVisibility'])}
      />
      <ChoiceCard
        field={requestsChoice.field}
        options={requestsChoice.options}
        value={settings.friendRequestsFrom}
        disabled={Boolean(pending.friendRequestsFrom)}
        onChange={(value) => void save('friendRequestsFrom', value as PrivacySettings['friendRequestsFrom'])}
      />
    </div>
  );
}

/** A setting with a few exclusive options, as radio cards (label + one-line explanation). */
function ChoiceCard({
  field,
  options,
  value,
  disabled,
  onChange,
}: {
  field: ChoiceField;
  options: readonly string[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('privacy');
  const descriptionId = `privacy-${field}-description`;
  return (
    <fieldset
      className="rounded-lg border border-border bg-card p-4 sm:p-5"
      aria-describedby={descriptionId}
      aria-busy={disabled || undefined}
    >
      <legend className="float-left w-full text-lg font-extrabold">{t(`${field}.title`)}</legend>
      <p id={descriptionId} className="clear-left pt-1 text-sm text-muted-foreground">
        {t(`${field}.description`)}
      </p>
      <div className="mt-4 grid gap-2">
        {options.map((option) => {
          const checked = value === option;
          return (
            <label
              key={option}
              className={cn(
                'press flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border-2 px-3 py-3',
                'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background',
                'has-[:disabled]:cursor-not-allowed',
                checked ? 'border-primary bg-primary-soft' : 'border-border bg-card hover:bg-muted'
              )}
            >
              <input
                type="radio"
                name={`privacy-${field}`}
                value={option}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(option)}
                className="mt-1 size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="block font-bold">{t(`${field}.options.${option}.label`)}</span>
                <span className="block text-sm text-muted-foreground">{t(`${field}.options.${option}.hint`)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
