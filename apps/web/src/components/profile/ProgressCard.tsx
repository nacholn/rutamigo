'use client';

import { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { SportSlug, UserStats, UserStatsTotals } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { Button } from '@/components/ui/form';
import { useUserStats } from '@/hooks/useUserStats';
import { ZERO_TOTALS, formatKm, formatMetres, splitMinutes, weekRangeLabel } from '@/lib/profile-stats';
import { WeeklyChart } from './WeeklyChart';

/**
 * The "Progress" card of a profile's Summary (Strava): sport chips (All + the sports they have
 * practised; picking one refetches the stats with `?sport=`), the selected week's dates, its
 * distance · time · elevation, and the weekly chart. `base` is the all-sports answer the profile
 * already loaded (its header counters come from it too).
 */
export function ProgressCard({ userKey, base }: { userKey: string; base: UserStats }) {
  const t = useTranslations('profile.progress');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const [sport, setSport] = useState<SportSlug | null>(null);
  const filtered = useUserStats(sport ? userKey : null, sport);
  const stats = sport ? filtered.stats : base;
  const weeks = stats?.weeks ?? [];
  const [selected, setSelected] = useState<number | null>(null);
  const index = selected === null ? weeks.length - 1 : Math.min(selected, weeks.length - 1);
  const week = weeks[index];
  const sports = base.sportsPracticed ?? [];

  const pick = (next: SportSlug | null) => {
    setSport(next);
    setSelected(null);
  };

  return (
    <section
      aria-labelledby="profile-progress-title"
      data-testid="progress-card"
      className="-mx-4 border-y border-border bg-card px-4 py-4 sm:mx-0 sm:rounded-lg sm:border-x"
    >
      <h2 id="profile-progress-title" className="font-heading text-lg font-bold">
        {t('title')}
      </h2>

      {sports.length > 0 && (
        <div role="group" aria-label={t('sportsLabel')} className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
          <SportChip pressed={sport === null} onClick={() => pick(null)} label={t('allSports')} />
          {sports.map((s) => (
            <SportChip key={s.sport} pressed={sport === s.sport} onClick={() => pick(s.sport)} label={sportsT(`${s.sport}.name`)} />
          ))}
        </div>
      )}

      {sport && filtered.status === 'loading' ? (
        <div role="status" aria-busy="true" className="mt-4 space-y-3">
          <span className="sr-only">{t('loading')}</span>
          <div className="h-12 animate-pulse rounded-md bg-muted" aria-hidden="true" />
          <div className="h-40 animate-pulse rounded-md bg-muted" aria-hidden="true" />
        </div>
      ) : sport && filtered.status === 'error' ? (
        <ProgressError onRetry={() => void filtered.retry()} />
      ) : (
        <>
          <p className="mt-3 text-sm font-semibold text-muted-foreground" aria-live="polite" data-testid="progress-range">
            {week
              ? index === weeks.length - 1
                ? t('thisWeekRange', { range: weekRangeLabel(week.weekStart, locale) })
                : t('weekRange', { range: weekRangeLabel(week.weekStart, locale) })
              : t('thisWeek')}
          </p>
          <WeekMetrics totals={week ?? stats?.thisWeek ?? ZERO_TOTALS} />
          {weeks.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-bold">{t('chartTitle', { weeks: weeks.length })}</h3>
              <div className="mt-2">
                <WeeklyChart weeks={weeks} selected={index} onSelect={setSelected} />
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

function SportChip({ pressed, onClick, label }: { pressed: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'press inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-bold transition-colors',
        pressed ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:bg-muted'
      )}
    >
      {label}
    </button>
  );
}

/** Distance · time · elevation of one week, big numbers over small labels. */
export function WeekMetrics({ totals }: { totals: UserStatsTotals }) {
  const t = useTranslations('profile.progress');
  const locale = useLocale();
  const { h, m } = splitMinutes(totals.durationMin);
  const metrics = [
    { key: 'distance', label: t('distance'), value: t('km', { value: formatKm(totals.distanceKm, locale) }) },
    { key: 'time', label: t('time'), value: h > 0 ? t('hours', { h, m }) : t('minutes', { m }) },
    { key: 'elevation', label: t('elevation'), value: t('m', { value: formatMetres(totals.elevationM, locale) }) },
  ];
  return (
    <dl className="mt-2 grid grid-cols-3 gap-2" data-testid="week-metrics">
      {metrics.map((metric) => (
        <div key={metric.key} className="min-w-0" data-metric={metric.key}>
          <dt className="text-xs text-muted-foreground">{metric.label}</dt>
          <dd className="truncate text-xl font-bold leading-tight tabular">{metric.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProgressError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('profile.progress');
  const common = useTranslations('common');
  return (
    <div role="alert" className="mt-4 flex flex-col items-start gap-3">
      <p className="text-sm font-semibold text-destructive">{t('error')}</p>
      <Button variant="outline" onClick={onRetry}>
        <RotateCw aria-hidden="true" />
        {common('retry')}
      </Button>
    </div>
  );
}
