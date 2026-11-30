'use client';

import { useTranslations } from 'next-intl';
import {
  LEVELS,
  MEETUP_REQUIRED_FIELDS,
  SPORT_PRIMARY_METRIC,
  getSportAttributes,
  isSportSlug,
  type MeetupField,
} from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { Field, TextInput, inputClass } from '@/components/ui/form';
import { draftCapacityLimit, forcedVisibility } from '@/lib/meetup-draft';
import { MeetupRouteField } from './MeetupRouteField';
import { OptionalLabel, StepCard, type MeetupStepProps } from './shared';

/**
 * Step 3: the optional route (its stats fill what is left empty), distance, elevation, duration (required ones per MEETUP_REQUIRED_FIELDS), level,
 * pace range as m:ss/km (running, trail) or km/h (cycling; the parser converts it with
 * speedKmhToPace), the sport's meetup attributes, seats and visibility.
 */
export function MeetupPlanStep(props: MeetupStepProps) {
  const { draft, set, error, idPrefix } = props;
  const t = useTranslations('meetups.form');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const sport = isSportSlug(draft.sport) ? draft.sport : null;
  const required = new Set<MeetupField>(sport ? MEETUP_REQUIRED_FIELDS[sport] : []);
  const metric = sport ? SPORT_PRIMARY_METRIC[sport] : null;
  const attributes = sport ? getSportAttributes(sport, 'meetup') : [];
  const forced = forcedVisibility(draft.group);
  const limit = draftCapacityLimit(draft);

  const label = (field: MeetupField, text: string) => (required.has(field) ? text : <OptionalLabel>{text}</OptionalLabel>);

  return (
    <StepCard title={t('steps.plan')}>
      <MeetupRouteField {...props} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-distanceKm`} label={label('distanceKm', t('distance'))} error={error('distanceKm')}>
          {(aria) => (
            <TextInput {...aria} inputMode="decimal" autoComplete="off" value={draft.distanceKm} onChange={(e) => set({ distanceKm: e.target.value })} />
          )}
        </Field>
        <Field id={`${idPrefix}-elevationGainM`} label={label('elevationGainM', t('elevation'))} error={error('elevationGainM')}>
          {(aria) => (
            <TextInput {...aria} inputMode="numeric" autoComplete="off" value={draft.elevationGainM} onChange={(e) => set({ elevationGainM: e.target.value })} />
          )}
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">{label('estimatedMinutes', t('duration'))}</legend>
        <div className="grid grid-cols-2 gap-4">
          <Field id={`${idPrefix}-estimatedMinutes`} label={<span className="font-normal">{t('hours')}</span>} error={error('estimatedMinutes')}>
            {(aria) => (
              <TextInput {...aria} inputMode="numeric" autoComplete="off" value={draft.durationHours} onChange={(e) => set({ durationHours: e.target.value })} />
            )}
          </Field>
          <Field id={`${idPrefix}-durationMinutes`} label={<span className="font-normal">{t('minutes')}</span>}>
            {(aria) => (
              <TextInput {...aria} inputMode="numeric" autoComplete="off" value={draft.durationMinutes} onChange={(e) => set({ durationMinutes: e.target.value })} />
            )}
          </Field>
        </div>
      </fieldset>

      <Field id={`${idPrefix}-level`} label={<OptionalLabel>{t('level')}</OptionalLabel>} error={error('level')}>
        {(aria) => (
          <select {...aria} className={inputClass} value={draft.level} onChange={(e) => set({ level: e.target.value })}>
            <option value="">{t('levelAny')}</option>
            {LEVELS.map((level) => (
              <option key={level} value={level}>
                {levelsT(level)}
              </option>
            ))}
          </select>
        )}
      </Field>

      {metric === 'pace' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${idPrefix}-paceMinSecPerKm`} label={<OptionalLabel>{t('paceMin')}</OptionalLabel>} error={error('paceMinSecPerKm')} hint={t('paceHint')}>
            {(aria) => <TextInput {...aria} inputMode="decimal" autoComplete="off" placeholder="5:00" value={draft.paceMin} onChange={(e) => set({ paceMin: e.target.value })} />}
          </Field>
          <Field id={`${idPrefix}-paceMaxSecPerKm`} label={<OptionalLabel>{t('paceMax')}</OptionalLabel>} error={error('paceMaxSecPerKm')} hint={t('paceHint')}>
            {(aria) => <TextInput {...aria} inputMode="decimal" autoComplete="off" placeholder="6:00" value={draft.paceMax} onChange={(e) => set({ paceMax: e.target.value })} />}
          </Field>
        </div>
      )}
      {metric === 'speed' && (
        <div className="grid gap-4 sm:grid-cols-2">
          {/* The slowest speed is the maximum pace; the fastest the minimum one. */}
          <Field id={`${idPrefix}-paceMaxSecPerKm`} label={<OptionalLabel>{t('speedMin')}</OptionalLabel>} error={error('paceMaxSecPerKm')} hint={t('speedHint')}>
            {(aria) => <TextInput {...aria} inputMode="decimal" autoComplete="off" placeholder="20" value={draft.speedMin} onChange={(e) => set({ speedMin: e.target.value })} />}
          </Field>
          <Field id={`${idPrefix}-paceMinSecPerKm`} label={<OptionalLabel>{t('speedMax')}</OptionalLabel>} error={error('paceMinSecPerKm')} hint={t('speedHint')}>
            {(aria) => <TextInput {...aria} inputMode="decimal" autoComplete="off" placeholder="28" value={draft.speedMax} onChange={(e) => set({ speedMax: e.target.value })} />}
          </Field>
        </div>
      )}

      {attributes.length > 0 && sport && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">{t('attributes')}</legend>
          {error('attributes') && (
            <p role="alert" className="mb-2 text-sm font-semibold text-destructive">
              {error('attributes')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {attributes.map((a) => {
              const on = draft.attributes[a.key] === true;
              return (
                <button
                  key={a.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ attributes: { ...draft.attributes, [a.key]: !on } })}
                  className={cn(
                    'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-bold transition-colors',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-foreground hover:bg-muted'
                  )}
                >
                  {sportsT(`attributes.${sport}.${a.key}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-maxParticipants`} label={t('maxParticipants')} error={error('maxParticipants')} hint={t('maxParticipantsHint', { max: limit })}>
          {(aria) => (
            <TextInput
              {...aria}
              type="number"
              inputMode="numeric"
              min={1}
              max={limit}
              value={draft.maxParticipants}
              onChange={(e) => set({ maxParticipants: e.target.value })}
            />
          )}
        </Field>
        <Field
          id={`${idPrefix}-visibility`}
          label={t('visibility')}
          error={error('visibility')}
          hint={forced === 'private' ? t('visibilityForcedPrivate') : forced === 'public' ? t('visibilityForcedPublic') : undefined}
        >
          {(aria) => (
            <select
              {...aria}
              className={inputClass}
              value={forced ?? draft.visibility}
              disabled={forced !== null}
              onChange={(e) => set({ visibility: e.target.value === 'private' ? 'private' : 'public' })}
            >
              <option value="public">{t('visibilityPublic')}</option>
              <option value="private">{t('visibilityPrivate')}</option>
            </select>
          )}
        </Field>
      </div>
    </StepCard>
  );
}
