'use client';

import { useId, useState } from 'react';
import { Check, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  LEVELS,
  SPORT_DISCIPLINES,
  SPORT_PRIMARY_METRIC,
  SPORT_SLUGS,
  formatPace,
  getSportAttributes,
  hasPace,
  paceToSpeedKmh,
  parsePace,
  parseSpeed,
  type DisciplineSlug,
  type ProfileSport,
  type SportAttributeValue,
  type SportSlug,
} from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { inputClass } from '@/components/ui/form';
import { INVALID_PACE_DRAFT } from '@/lib/profile-form';

/** Literal classes per sport so Tailwind finds them. */
const TONE: Record<SportSlug, { selected: string; chip: string; dot: string }> = {
  running: {
    selected: 'border-sport-running bg-sport-running-soft',
    chip: 'border-sport-running bg-sport-running-soft text-sport-running-strong',
    dot: 'bg-sport-running',
  },
  trail: {
    selected: 'border-sport-trail bg-sport-trail-soft',
    chip: 'border-sport-trail bg-sport-trail-soft text-sport-trail-strong',
    dot: 'bg-sport-trail',
  },
  trekking: {
    selected: 'border-sport-trekking bg-sport-trekking-soft',
    chip: 'border-sport-trekking bg-sport-trekking-soft text-sport-trekking-strong',
    dot: 'bg-sport-trekking',
  },
  cycling: {
    selected: 'border-sport-cycling bg-sport-cycling-soft',
    chip: 'border-sport-cycling bg-sport-cycling-soft text-sport-cycling-strong',
    dot: 'bg-sport-cycling',
  },
};

const DEFAULT_LEVEL = 'intermediate';

/** How the stored s/km is written in the input: "5:30" (pace) or "25.7" (speed, km/h). */
function formatDraft(sport: SportSlug, secPerKm: number): string {
  return SPORT_PRIMARY_METRIC[sport] === 'speed' ? String(paceToSpeedKmh(secPerKm)) : formatPace(secPerKm);
}

/**
 * The sports a person practises, each with level, disciplines, usual pace (running, trail) or
 * speed (cycling, km/h) and the sport's own profile questions (SPORT_ATTRIBUTES).
 * Value-controlled: `onChange` gets the whole new list. A pace that cannot be read yet is sent
 * as INVALID_PACE_DRAFT, so the shared validation flags it on submit.
 * `error` shows under the sport at `index`, or under the legend when it has no index.
 */
export function SportPreferencesEditor({
  value,
  onChange,
  error,
}: {
  value: ProfileSport[];
  onChange: (sports: ProfileSport[]) => void;
  error?: { message: string; index?: number } | null;
}) {
  const t = useTranslations('profile.sports');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const baseId = useId();
  const [paceDrafts, setPaceDrafts] = useState<Partial<Record<SportSlug, string>>>(() =>
    Object.fromEntries(
      value.filter((s) => s.paceSecPerKm).map((s) => [s.sport, formatDraft(s.sport, s.paceSecPerKm!)])
    )
  );

  const find = (sport: SportSlug) => value.find((s) => s.sport === sport);
  const update = (sport: SportSlug, patch: Partial<ProfileSport>) =>
    onChange(value.map((s) => (s.sport === sport ? { ...s, ...patch } : s)));

  const toggle = (sport: SportSlug) => {
    const current = find(sport);
    if (current) {
      const rest = value.filter((s) => s.sport !== sport);
      // Removing the main sport hands the star to the next one.
      if (current.isPrimary && rest.length) rest[0] = { ...rest[0], isPrimary: true };
      onChange(rest);
    } else {
      onChange([
        ...value,
        {
          sport,
          level: DEFAULT_LEVEL,
          disciplines: [],
          paceSecPerKm: null,
          attributes: {},
          isPrimary: value.length === 0,
        },
      ]);
    }
  };

  const toggleDiscipline = (sport: SportSlug, discipline: DisciplineSlug) => {
    const current = find(sport)!;
    const disciplines = current.disciplines.includes(discipline)
      ? current.disciplines.filter((d) => d !== discipline)
      : [...current.disciplines, discipline];
    update(sport, { disciplines });
  };

  const changePace = (sport: SportSlug, text: string) => {
    setPaceDrafts((drafts) => ({ ...drafts, [sport]: text }));
    const parsed = SPORT_PRIMARY_METRIC[sport] === 'speed' ? parseSpeed(sport, text) : parsePace(text);
    const paceSecPerKm = text.trim() ? (parsed ?? INVALID_PACE_DRAFT) : null;
    update(sport, { paceSecPerKm });
  };

  const changeAttribute = (sport: SportSlug, key: string, next: SportAttributeValue | null) => {
    const rest = { ...(find(sport)!.attributes ?? {}) };
    delete rest[key];
    update(sport, { attributes: next === null ? rest : { ...rest, [key]: next } });
  };

  const makePrimary = (sport: SportSlug) =>
    onChange(value.map((s) => ({ ...s, isPrimary: s.sport === sport })));

  const errorIndex = error?.index;
  const legendError = error && errorIndex === undefined ? error.message : null;

  return (
    <fieldset aria-describedby={legendError ? `${baseId}-error` : `${baseId}-hint`}>
      <legend className="text-sm font-bold">{t('legend')}</legend>
      <p id={`${baseId}-hint`} className="mt-1 text-sm text-muted-foreground">
        {t('hint', { max: SPORT_SLUGS.length })}
      </p>
      {legendError && (
        <p id={`${baseId}-error`} role="alert" className="mt-1 text-sm font-semibold text-destructive">
          {legendError}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {SPORT_SLUGS.map((sport) => {
          const selected = find(sport);
          const index = value.findIndex((s) => s.sport === sport);
          const sportError = errorIndex !== undefined && errorIndex === index ? error?.message : null;
          const tone = TONE[sport];
          const id = `${baseId}-${sport}`;

          return (
            <div
              key={sport}
              className={cn(
                'rounded-2xl border-2 bg-card transition-colors',
                selected ? tone.selected : 'border-border'
              )}
            >
              <button
                type="button"
                aria-pressed={Boolean(selected)}
                aria-controls={selected ? `${id}-body` : undefined}
                onClick={() => toggle(sport)}
                className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left"
              >
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
                    selected ? 'border-transparent bg-ink text-sun dark:bg-sun dark:text-ink' : 'border-input'
                  )}
                  aria-hidden="true"
                >
                  {selected && <Check className="size-4" />}
                </span>
                <span className="flex-1">
                  <span className="flex items-center gap-2 font-heading text-lg font-bold">
                    <span className={cn('size-2.5 rounded-full', tone.dot)} aria-hidden="true" />
                    {sportsT(`${sport}.name`)}
                  </span>
                  <span className="block text-sm text-muted-foreground">{sportsT(`${sport}.tagline`)}</span>
                </span>
                {selected?.isPrimary && value.length > 1 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-xs font-bold text-sun dark:bg-sun dark:text-ink">
                    <Star className="size-3" aria-hidden="true" />
                    {t('primary')}
                  </span>
                )}
              </button>

              {selected && (
                <div id={`${id}-body`} className="space-y-5 border-t border-border/70 px-4 pb-5 pt-4">
                  <fieldset>
                    <legend className="text-sm font-bold">{t('level')}</legend>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {LEVELS.map((level) => (
                        <label
                          key={level}
                          className={cn(
                            'flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 text-center text-sm font-bold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                            selected.level === level ? 'border-foreground bg-foreground text-background' : 'border-input bg-card hover:bg-muted'
                          )}
                        >
                          <input
                            type="radio"
                            name={`${id}-level`}
                            value={level}
                            checked={selected.level === level}
                            onChange={() => update(sport, { level })}
                            className="sr-only"
                          />
                          {levelsT(level)}
                        </label>
                      ))}
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">{levelsT(`hints.${selected.level}`)}</p>
                  </fieldset>

                  <fieldset>
                    <legend className="text-sm font-bold">{t('disciplines')}</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {SPORT_DISCIPLINES[sport].map((discipline) => {
                        const on = selected.disciplines.includes(discipline);
                        return (
                          <button
                            key={discipline}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleDiscipline(sport, discipline)}
                            className={cn(
                              'min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors',
                              on ? tone.chip : 'border-input bg-card hover:bg-muted'
                            )}
                          >
                            {sportsT(`disciplines.${sport}.${discipline}`)}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  {hasPace(sport) && (
                    <div className="space-y-1.5">
                      <label htmlFor={`${id}-pace`} className="block text-sm font-bold">
                        {SPORT_PRIMARY_METRIC[sport] === 'speed' ? t('speed') : t('pace')}
                      </label>
                      <input
                        id={`${id}-pace`}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder={SPORT_PRIMARY_METRIC[sport] === 'speed' ? '25' : '5:30'}
                        value={paceDrafts[sport] ?? ''}
                        onChange={(e) => changePace(sport, e.target.value)}
                        aria-describedby={`${id}-pace-hint`}
                        className={cn(inputClass, 'w-32 tabular')}
                      />
                      <p id={`${id}-pace-hint`} className="text-sm text-muted-foreground">
                        {SPORT_PRIMARY_METRIC[sport] === 'speed' ? t('speedHint') : t('paceHint')}
                      </p>
                    </div>
                  )}

                  {getSportAttributes(sport, 'profile').map((attr) => {
                    const current = selected.attributes?.[attr.key];
                    const label = sportsT(`attributes.${sport}.${attr.key}`);
                    if (attr.type === 'boolean') {
                      return (
                        <label
                          key={attr.key}
                          className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-bold"
                        >
                          <input
                            type="checkbox"
                            checked={current === true}
                            onChange={(e) => changeAttribute(sport, attr.key, e.target.checked ? true : null)}
                            className="size-5 accent-ink"
                          />
                          {label}
                        </label>
                      );
                    }
                    return (
                      <fieldset key={attr.key}>
                        <legend className="text-sm font-bold">{label}</legend>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {attr.options.map((option) => {
                            const on = current === option;
                            return (
                              <button
                                key={option}
                                type="button"
                                aria-pressed={on}
                                onClick={() => changeAttribute(sport, attr.key, on ? null : option)}
                                className={cn(
                                  'min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors',
                                  on ? tone.chip : 'border-input bg-card hover:bg-muted'
                                )}
                              >
                                {sportsT(`attributes.${sport}.${attr.key}_options.${option}`)}
                              </button>
                            );
                          })}
                        </div>
                      </fieldset>
                    );
                  })}

                  {value.length > 1 && !selected.isPrimary && (
                    <button
                      type="button"
                      onClick={() => makePrimary(sport)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-secondary hover:bg-secondary-soft"
                    >
                      <Star className="size-4" aria-hidden="true" />
                      {t('makePrimary')}
                    </button>
                  )}

                  {sportError && (
                    <p role="alert" className="text-sm font-semibold text-destructive">
                      {sportError}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
