'use client';

import { useId } from 'react';
import { Repeat } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { Field, TextInput, inputClass } from '@/components/ui/form';
import {
  INTERVAL_OPTIONS,
  WEEKDAY_OPTIONS,
  ruleSummary,
  toggleWeekday,
  weekdayName,
  type RepeatDraft,
  type SeriesFormError,
} from '@/lib/meetup-series';
import { todayKey } from '@/lib/meetups';
import { OptionalLabel } from './shared';

/**
 * "Repeat every week" (group owner / admins only): weekday chips (ISO 1–7, localized short
 * names), every N weeks and an optional last day. `toggle={false}` hides the switch (series
 * edit: a series always repeats). Errors of `weekdays | intervalWeeks | endsOn` show here.
 */
export function SeriesRepeatFields({
  repeat,
  onChange,
  time,
  timezone,
  minDate,
  error,
  idPrefix,
  toggle = true,
}: {
  repeat: RepeatDraft;
  onChange: (repeat: RepeatDraft) => void;
  /** The meetup's time ("19:30"), for the summary line. */
  time: string;
  timezone: string;
  /** Earliest allowed end (the first day). */
  minDate?: string;
  error: SeriesFormError | null;
  idPrefix: string;
  toggle?: boolean;
}) {
  const t = useTranslations('series');
  const fieldT = useTranslations('meetups.fieldErrors');
  const locale = useLocale();
  const switchId = useId();
  const legendId = useId();
  const message = (field: string) =>
    error && error.field === field ? fieldT(error.code, { max: error.values?.max ?? 0, occupied: 0 }) : null;
  const set = (patch: Partial<RepeatDraft>) => onChange({ ...repeat, ...patch });
  const summary =
    repeat.enabled && repeat.weekdays.length > 0 && /^\d{2}:\d{2}$/.test(time)
      ? ruleSummary({ weekdays: repeat.weekdays, intervalWeeks: repeat.intervalWeeks, localTime: time, endsOn: repeat.endsOn || null }, locale, (k, v) => t(k, v))
      : null;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6" aria-labelledby={`${switchId}-title`}>
      {toggle ? (
        <label htmlFor={switchId} className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <Repeat className="size-5 text-secondary" aria-hidden="true" />
            <span id={`${switchId}-title`} className="font-extrabold">
              {t('repeat.toggle')}
            </span>
          </span>
          <input
            id={switchId}
            type="checkbox"
            role="switch"
            aria-checked={repeat.enabled}
            aria-describedby={`${switchId}-hint`}
            className="size-6 accent-primary"
            checked={repeat.enabled}
            onChange={(e) => set({ enabled: e.target.checked })}
          />
        </label>
      ) : (
        <h2 id={`${switchId}-title`} className="flex items-center gap-2 text-xl font-extrabold">
          <Repeat className="size-5 text-secondary" aria-hidden="true" />
          {t('repeat.title')}
        </h2>
      )}
      <p id={`${switchId}-hint`} className="text-sm text-muted-foreground">
        {t('repeat.hint')}
      </p>

      {repeat.enabled && (
        <>
          <fieldset aria-describedby={message('weekdays') ? `${idPrefix}-weekdays-error` : undefined}>
            <legend id={legendId} className="text-sm font-bold">
              {t('repeat.weekdays')}
            </legend>
            <div id={`${idPrefix}-weekdays`} tabIndex={-1} className="mt-2 flex flex-wrap gap-2">
              {WEEKDAY_OPTIONS.map((day) => {
                const on = repeat.weekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    aria-label={weekdayName(day, locale)}
                    onClick={() => set({ weekdays: toggleWeekday(repeat.weekdays, day) })}
                    className={cn(
                      'inline-flex min-h-11 min-w-12 items-center justify-center rounded-full border px-3 text-sm font-bold capitalize',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-foreground hover:bg-muted'
                    )}
                  >
                    {weekdayName(day, locale, 'short')}
                  </button>
                );
              })}
            </div>
            {message('weekdays') && (
              <p id={`${idPrefix}-weekdays-error`} role="alert" className="mt-1.5 text-sm font-semibold text-destructive">
                {message('weekdays')}
              </p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${idPrefix}-intervalWeeks`} label={t('repeat.interval')} error={message('intervalWeeks')}>
              {(aria) => (
                <select {...aria} className={inputClass} value={repeat.intervalWeeks} onChange={(e) => set({ intervalWeeks: Number(e.target.value) })}>
                  {INTERVAL_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {t('repeat.intervalOption', { count: n })}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id={`${idPrefix}-endsOn`}
              label={<OptionalLabel>{t('repeat.endsOn')}</OptionalLabel>}
              error={message('endsOn')}
              hint={t('repeat.endsOnHint')}
            >
              {(aria) => (
                <TextInput
                  {...aria}
                  type="date"
                  min={minDate ?? todayKey(timezone)}
                  value={repeat.endsOn}
                  onChange={(e) => set({ endsOn: e.target.value })}
                />
              )}
            </Field>
          </div>

          {message('recurrence') && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {message('recurrence')}
            </p>
          )}
          {summary && (
            <p className="rounded-xl bg-secondary-soft px-4 py-3 text-sm font-bold text-foreground first-letter:uppercase" aria-live="polite">
              {summary}
            </p>
          )}
        </>
      )}
    </section>
  );
}
