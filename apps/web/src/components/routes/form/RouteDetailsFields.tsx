'use client';

import { useTranslations } from 'next-intl';
import { ROUTE_DIFFICULTIES, ROUTE_LIMITS, ROUTE_TERRAINS, ROUTE_TYPES, SPORT_SLUGS } from '@rutamigo/config';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { Field, TextArea, TextInput, inputClass } from '@/components/ui/form';
import { Optional, RouteFormCard, ToggleChip, type RouteSectionProps } from './shared';

/**
 * Name, description, sports (1–4), difficulty, terrain, type, link and starting town (optional
 * with a GPX: the backend takes the nearest town to the start).
 */
export function RouteDetailsFields({ draft, set, error, idPrefix, townOptional }: RouteSectionProps & { townOptional: boolean }) {
  const t = useTranslations('routes.form');
  const routesT = useTranslations('routes');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const full = draft.sports.length >= ROUTE_LIMITS.sportsMax;

  const toggleSport = (sport: (typeof SPORT_SLUGS)[number]) => {
    const on = draft.sports.includes(sport);
    const sports = on ? draft.sports.filter((s) => s !== sport) : [...draft.sports, sport];
    const estimates = { ...draft.estimates };
    if (on) delete estimates[sport];
    set({ sports, estimates });
  };

  return (
    <RouteFormCard title={t('basicsTitle')}>
      <Field id={`${idPrefix}-title`} label={t('title')} error={error('title')}>
        {(aria) => (
          <TextInput
            {...aria}
            autoComplete="off"
            maxLength={ROUTE_LIMITS.titleMax}
            placeholder={t('titlePlaceholder')}
            value={draft.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">{t('sports')}</legend>
        <div className="flex flex-wrap gap-2" id={`${idPrefix}-sports`} tabIndex={-1}>
          {SPORT_SLUGS.map((sport) => {
            const on = draft.sports.includes(sport);
            return (
              <ToggleChip key={sport} pressed={on} disabled={!on && full} onClick={() => toggleSport(sport)}>
                {sportsT(`${sport}.name`)}
              </ToggleChip>
            );
          })}
        </div>
        {error('sports') ? (
          <p role="alert" className="mt-1.5 text-sm font-semibold text-destructive">
            {error('sports')}
          </p>
        ) : (
          <p className="mt-1.5 text-sm text-muted-foreground">{t('sportsHint', { max: ROUTE_LIMITS.sportsMax })}</p>
        )}
      </fieldset>

      <Field
        id={`${idPrefix}-municipalityId`}
        label={townOptional ? <Optional>{t('municipality')}</Optional> : t('municipality')}
        error={error('municipalityId')}
        hint={townOptional ? t('municipalityGpxHint') : undefined}
      >
        {(aria) => <MunicipalityPicker aria={aria} value={draft.municipality} onChange={(m) => set({ municipality: m })} />}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-difficulty`} label={<Optional>{t('difficulty')}</Optional>} error={error('difficulty')}>
          {(aria) => (
            <select {...aria} className={inputClass} value={draft.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
              <option value="">{t('notSet')}</option>
              {ROUTE_DIFFICULTIES.map((level) => (
                <option key={level} value={level}>
                  {levelsT(level)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id={`${idPrefix}-routeType`} label={<Optional>{t('routeType')}</Optional>} error={error('routeType')} hint={townOptional ? t('routeTypeGpxHint') : undefined}>
          {(aria) => (
            <select {...aria} className={inputClass} value={draft.routeType} onChange={(e) => set({ routeType: e.target.value })}>
              <option value="">{t('notSet')}</option>
              {ROUTE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {routesT(`routeType.${type}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">
          <Optional>{t('terrain')}</Optional>
        </legend>
        <div className="flex flex-wrap gap-2" id={`${idPrefix}-terrain`} tabIndex={-1}>
          {ROUTE_TERRAINS.map((terrain) => {
            const on = draft.terrain.includes(terrain);
            return (
              <ToggleChip
                key={terrain}
                pressed={on}
                onClick={() => set({ terrain: on ? draft.terrain.filter((x) => x !== terrain) : [...draft.terrain, terrain] })}
              >
                {routesT(`terrain.${terrain}`)}
              </ToggleChip>
            );
          })}
        </div>
        {error('terrain') && (
          <p role="alert" className="mt-1.5 text-sm font-semibold text-destructive">
            {error('terrain')}
          </p>
        )}
      </fieldset>

      <Field id={`${idPrefix}-description`} label={<Optional>{t('description')}</Optional>} error={error('description')}>
        {(aria) => (
          <TextArea {...aria} maxLength={ROUTE_LIMITS.descriptionMax} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
        )}
      </Field>

      <Field id={`${idPrefix}-url`} label={<Optional>{t('url')}</Optional>} error={error('url')}>
        {(aria) => (
          <TextInput
            {...aria}
            type="url"
            inputMode="url"
            autoComplete="off"
            maxLength={ROUTE_LIMITS.urlMax}
            placeholder="https://"
            value={draft.url}
            onChange={(e) => set({ url: e.target.value })}
          />
        )}
      </Field>
    </RouteFormCard>
  );
}
