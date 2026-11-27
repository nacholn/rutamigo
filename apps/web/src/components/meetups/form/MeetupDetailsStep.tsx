'use client';

import { useState } from 'react';
import { LocateFixed, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  MEETUP_DESCRIPTION_MAX_LENGTH,
  MEETUP_MEETING_POINT_MAX_LENGTH,
  MEETUP_TITLE_MAX_LENGTH,
  MEETUP_URL_MAX_LENGTH,
} from '@rutamigo/config';
import { Field, TextArea, TextInput } from '@/components/ui/form';
import { OptionalLabel, StepCard, type MeetupStepProps } from './shared';

/** Step 2: title, description, meeting point (+ optional exact location) and links. */
export function MeetupDetailsStep({ draft, set, error, idPrefix }: MeetupStepProps) {
  const t = useTranslations('meetups.form');
  const [locating, setLocating] = useState<'idle' | 'locating' | 'error'>('idle');
  const hasLocation = draft.meetingLatitude !== null && draft.meetingLongitude !== null;

  const locate = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return setLocating('error');
    setLocating('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        set({
          meetingLatitude: Math.round(coords.latitude * 1e6) / 1e6,
          meetingLongitude: Math.round(coords.longitude * 1e6) / 1e6,
        });
        setLocating('idle');
      },
      () => setLocating('error'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  return (
    <StepCard title={t('steps.details')}>
      <Field id={`${idPrefix}-title`} label={t('title')} error={error('title')}>
        {(aria) => (
          <TextInput
            {...aria}
            autoComplete="off"
            maxLength={MEETUP_TITLE_MAX_LENGTH}
            placeholder={t('titlePlaceholder')}
            value={draft.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>

      <Field id={`${idPrefix}-description`} label={<OptionalLabel>{t('description')}</OptionalLabel>} error={error('description')}>
        {(aria) => (
          <TextArea
            {...aria}
            maxLength={MEETUP_DESCRIPTION_MAX_LENGTH}
            placeholder={t('descriptionPlaceholder')}
            value={draft.description}
            onChange={(e) => set({ description: e.target.value })}
          />
        )}
      </Field>

      <Field
        id={`${idPrefix}-meetingPointName`}
        label={<OptionalLabel>{t('meetingPoint')}</OptionalLabel>}
        error={error('meetingPointName') ?? error('meetingLatitude') ?? error('meetingLongitude')}
        hint={t('meetingPointHint')}
      >
        {(aria) => (
          <TextInput
            {...aria}
            autoComplete="off"
            maxLength={MEETUP_MEETING_POINT_MAX_LENGTH}
            placeholder={t('meetingPointPlaceholder')}
            value={draft.meetingPointName}
            onChange={(e) => set({ meetingPointName: e.target.value })}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        {hasLocation ? (
          <>
            <p className="text-sm font-semibold tabular" role="status">
              {t('locationAdded', { lat: draft.meetingLatitude!.toFixed(5), lng: draft.meetingLongitude!.toFixed(5) })}
            </p>
            <button
              type="button"
              onClick={() => set({ meetingLatitude: null, meetingLongitude: null })}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-destructive hover:bg-destructive-soft"
            >
              <X className="size-4" aria-hidden="true" />
              {t('removeLocation')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={locate}
            disabled={locating === 'locating'}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-secondary hover:bg-secondary-soft disabled:opacity-60"
          >
            <LocateFixed className="size-4" aria-hidden="true" />
            {locating === 'locating' ? t('locating') : t('useLocation')}
          </button>
        )}
        {locating === 'error' && (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {t('locationError')}
          </p>
        )}
      </div>

      <fieldset className="space-y-4">
        <legend className="text-sm font-bold">
          <OptionalLabel>{t('links')}</OptionalLabel>
        </legend>
        {(['stravaUrl', 'instagramUrl', 'facebookUrl'] as const).map((key) => (
          <Field key={key} id={`${idPrefix}-${key}`} label={t(key)} error={error(key)}>
            {(aria) => (
              <TextInput
                {...aria}
                type="url"
                inputMode="url"
                autoComplete="off"
                maxLength={MEETUP_URL_MAX_LENGTH}
                placeholder="https://"
                value={draft[key]}
                onChange={(e) => set({ [key]: e.target.value })}
              />
            )}
          </Field>
        ))}
      </fieldset>
    </StepCard>
  );
}
