'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatRouteMinutes, type RouteStats, type SportSlug } from '@rutamigo/config';
import { Field, TextInput } from '@/components/ui/form';
import { estimatePlaceholder } from '@/lib/routes';
import { Optional, RouteFormCard, type RouteSectionProps } from './shared';

/**
 * Distance and elevation. Typed for a manual route; read-only (from the file) when the route
 * has a GPX — stored or about to be uploaded — since the backend refuses them then.
 */
export function RouteStatsFields({
  draft,
  set,
  error,
  idPrefix,
  fromGpx,
  stored,
}: RouteSectionProps & { fromGpx: boolean; stored: RouteStats | null }) {
  const t = useTranslations('routes.form');
  const statsT = useTranslations('routes.stats');
  const locale = useLocale();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);

  if (fromGpx) {
    const rows = stored
      ? ([
          ['distance', stored.distanceKm, 'km'],
          ['gain', stored.elevationGainM, 'm'],
          ['loss', stored.elevationLossM, 'm'],
          ['maxAltitude', stored.maxAltitudeM, 'm'],
        ] as const)
      : [];
    return (
      <RouteFormCard title={t('statsTitle')}>
        <p className="text-sm text-muted-foreground" data-testid="stats-from-gpx">
          {t('statsFromGpx')}
        </p>
        {rows.length > 0 && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {rows.map(([key, value, unit]) => (
              <div key={key} className="rounded-xl bg-muted px-3 py-2">
                <dt className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{statsT(key)}</dt>
                <dd className="font-black tabular">{value === null ? '—' : statsT(unit, { value: number(value) })}</dd>
              </div>
            ))}
          </dl>
        )}
      </RouteFormCard>
    );
  }

  const input = (key: 'distanceKm' | 'elevationGainM' | 'elevationLossM' | 'maxAltitudeM', label: string, required: boolean, decimal: boolean) => (
    <Field id={`${idPrefix}-${key}`} label={required ? label : <Optional>{label}</Optional>} error={error(key)}>
      {(aria) => (
        <TextInput {...aria} inputMode={decimal ? 'decimal' : 'numeric'} autoComplete="off" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} />
      )}
    </Field>
  );

  return (
    <RouteFormCard title={t('statsTitle')}>
      <div className="grid gap-4 sm:grid-cols-2">
        {input('distanceKm', t('distance'), true, true)}
        {input('elevationGainM', t('gain'), false, false)}
        {input('elevationLossM', t('loss'), false, false)}
        {input('maxAltitudeM', t('maxAltitude'), false, false)}
      </div>
    </RouteFormCard>
  );
}

/**
 * Minutes per chosen sport. Empty = automatic: the computed estimate (estimateMinutes) is the
 * placeholder; typing a value makes it manual (it then survives a new GPX or distance).
 */
export function RouteEstimatesFields({
  draft,
  set,
  error,
  idPrefix,
  stored,
  pendingGpx,
}: RouteSectionProps & { stored: RouteStats | null; pendingGpx: boolean }) {
  const t = useTranslations('routes.form');
  const sportsT = useTranslations('sports');
  if (draft.sports.length === 0) return null;

  const hintOf = (sport: SportSlug, auto: number | null) => {
    if (draft.estimates[sport]?.trim()) return t('estimateManual');
    if (pendingGpx) return t('estimatePending');
    return auto === null ? t('estimateNone') : t('estimateAuto', { time: formatRouteMinutes(auto) });
  };

  return (
    <RouteFormCard title={t('estimatesTitle')}>
      <p className="text-sm text-muted-foreground">{t('estimatesHint')}</p>
      {error('estimatedMinutes') && (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {error('estimatedMinutes')}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2" id={`${idPrefix}-estimatedMinutes`} tabIndex={-1}>
        {draft.sports.map((sport) => {
          const auto = estimatePlaceholder(sport, draft, { stored, pendingGpx });
          return (
            <Field key={sport} id={`${idPrefix}-estimate-${sport}`} label={t('minutes', { sport: sportsT(`${sport}.name`) })} hint={hintOf(sport, auto)}>
              {(aria) => (
                <TextInput
                  {...aria}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={auto === null ? '' : String(auto)}
                  value={draft.estimates[sport] ?? ''}
                  onChange={(e) => set({ estimates: { ...draft.estimates, [sport]: e.target.value } })}
                />
              )}
            </Field>
          );
        })}
      </div>
    </RouteFormCard>
  );
}
