'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LEVELS, SPORT_DISCIPLINES, SPORT_SLUGS, type Municipality, type SportSlug } from '@rutamigo/config';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { Field, inputClass } from '@/components/ui/form';
import { publicApi } from '@/lib/api';

/** The sport filters every list shares, as query-string values ('' = any). */
export interface SportFilterValues {
  sport: string;
  discipline: string;
  level: string;
  /** INE code. */
  municipality: string;
  [key: string]: string;
}

export const SPORT_FILTER_DEFAULTS: SportFilterValues = { sport: '', discipline: '', level: '', municipality: '' };

const isSport = (value: string): value is SportSlug => (SPORT_SLUGS as readonly string[]).includes(value);

/**
 * Sport, discipline (of the chosen sport), level and town, for a FilterPanel fed by
 * useUrlFilters. Changing the sport clears a discipline that no longer applies. The town comes
 * from the URL as an id and is looked up once to show its name.
 */
export function SportFilterFields({
  values,
  onChange,
  idPrefix = 'filter',
}: {
  values: SportFilterValues;
  onChange: (patch: Partial<SportFilterValues>) => void;
  idPrefix?: string;
}) {
  const t = useTranslations('filters');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const [municipality, setMunicipality] = useState<Municipality | null>(null);

  const sport = isSport(values.sport) ? values.sport : null;

  useEffect(() => {
    const id = values.municipality;
    if (!id) {
      setMunicipality(null);
      return;
    }
    if (municipality?.id === id) return;
    let cancelled = false;
    void publicApi<Municipality[]>(`/api/public/municipalities?id=${encodeURIComponent(id)}`).then((res) => {
      if (!cancelled && res.ok) setMunicipality(res.data[0] ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [values.municipality, municipality?.id]);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${idPrefix}-sport`} label={t('sport')}>
        {(aria) => (
          <select
            {...aria}
            className={inputClass}
            value={values.sport}
            onChange={(e) => {
              const next = e.target.value;
              const keep = isSport(next) && (SPORT_DISCIPLINES[next] as readonly string[]).includes(values.discipline);
              onChange({ sport: next, discipline: keep ? values.discipline : '' });
            }}
          >
            <option value="">{t('any')}</option>
            {SPORT_SLUGS.map((slug) => (
              <option key={slug} value={slug}>
                {sportsT(`${slug}.name`)}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field id={`${idPrefix}-discipline`} label={t('discipline')} hint={sport ? undefined : t('disciplineHint')}>
        {(aria) => (
          <select
            {...aria}
            className={inputClass}
            value={sport ? values.discipline : ''}
            disabled={!sport}
            onChange={(e) => onChange({ discipline: e.target.value })}
          >
            <option value="">{t('any')}</option>
            {sport &&
              SPORT_DISCIPLINES[sport].map((d) => (
                <option key={d} value={d}>
                  {sportsT(`disciplines.${sport}.${d}`)}
                </option>
              ))}
          </select>
        )}
      </Field>

      <Field id={`${idPrefix}-level`} label={t('level')}>
        {(aria) => (
          <select
            {...aria}
            className={inputClass}
            value={values.level}
            onChange={(e) => onChange({ level: e.target.value })}
          >
            <option value="">{t('any')}</option>
            {LEVELS.map((level) => (
              <option key={level} value={level}>
                {levelsT(level)}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field id={`${idPrefix}-municipality`} label={t('municipality')}>
        {(aria) => (
          <MunicipalityPicker
            aria={aria}
            value={municipality}
            onChange={(next) => {
              setMunicipality(next);
              onChange({ municipality: next?.id ?? '' });
            }}
          />
        )}
      </Field>
    </div>
  );
}
