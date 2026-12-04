'use client';

import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Clock3, Hash, MapPin, Mountain, MountainSnow, Repeat, Route as RouteIcon, Signal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatRouteMinutes, type RouteSport, type RouteSummary } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { PhotoCredit } from '@/components/images/PhotoCredit';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';

type HeroData = Pick<RouteSummary, 'title' | 'municipality' | 'sports' | 'routeType' | 'terrain' | 'mainImagePathBase' | 'isPublished'> & {
  /** Credit of an imported photo (route detail only). */
  mainImageCredit?: string | null;
};

/** Title, cover (first photo or the generated map), sports, town, type and terrain chips. */
export function RouteHero({ route, children }: { route: HeroData; children?: ReactNode }) {
  const t = useTranslations('routes');
  const sportsT = useTranslations('sports');
  return (
    <section className="-mx-4 overflow-hidden border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x">
      {route.mainImagePathBase && (
        <ResponsiveImage pathBase={route.mainImagePathBase} alt="" size="medium" loading="eager" className="aspect-[1200/630] w-full" />
      )}
      {route.mainImagePathBase && <PhotoCredit credit={route.mainImageCredit} />}
      <div className="space-y-3 p-5 sm:p-6">
        <ul className="flex flex-wrap gap-2" aria-label={t('detail.sports')}>
          {route.sports.map((s) => (
            <li key={s.sport}>
              <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
            </li>
          ))}
        </ul>
        <h1 className="break-words text-3xl font-black sm:text-4xl">{route.title}</h1>
        <p className="flex items-center gap-2 text-muted-foreground">
          <MapPin className="size-5 shrink-0" aria-hidden="true" />
          {route.municipality.name} · {route.municipality.provinceName}
        </p>
        {(route.routeType || route.terrain.length > 0) && (
          <ul className="flex flex-wrap gap-2" aria-label={t('stats.terrain')}>
            {route.routeType && (
              <li className="inline-flex min-h-8 items-center gap-1 rounded-full bg-secondary-soft px-3 text-sm font-bold text-secondary">
                {route.routeType === 'circular' && <Repeat className="size-4" aria-hidden="true" />}
                {t(`routeType.${route.routeType}`)}
              </li>
            )}
            {route.terrain.map((terrain) => (
              <li key={terrain} className="inline-flex min-h-8 items-center rounded-full bg-muted px-3 text-sm font-bold">
                {t(`terrain.${terrain}`)}
              </li>
            ))}
          </ul>
        )}
        {children}
      </div>
    </section>
  );
}

type StatsData = Pick<RouteSummary, 'distanceKm' | 'elevationGainM' | 'elevationLossM' | 'maxAltitudeM' | 'minAltitudeM' | 'difficulty'> & {
  pointsCount?: number | null;
};

/** Distance, gain / loss, max / min altitude, difficulty and track points. */
export function RouteStatGrid({ route }: { route: StatsData }) {
  const t = useTranslations('routes.stats');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);
  type Tile = { key: string; icon: ReactNode; label: string; value: string };
  const tiles = (
    [
      route.distanceKm !== null && { key: 'distance', icon: <RouteIcon />, label: t('distance'), value: t('km', { value: number(route.distanceKm) }) },
      route.elevationGainM !== null && { key: 'gain', icon: <ArrowUpRight />, label: t('gain'), value: t('m', { value: number(route.elevationGainM) }) },
      route.elevationLossM !== null && { key: 'loss', icon: <ArrowDownRight />, label: t('loss'), value: t('m', { value: number(route.elevationLossM) }) },
      route.maxAltitudeM !== null && { key: 'max', icon: <MountainSnow />, label: t('maxAltitude'), value: t('m', { value: number(route.maxAltitudeM) }) },
      route.minAltitudeM !== null && { key: 'min', icon: <Mountain />, label: t('minAltitude'), value: t('m', { value: number(route.minAltitudeM) }) },
      route.difficulty && { key: 'difficulty', icon: <Signal />, label: t('difficulty'), value: levelsT(route.difficulty) },
      route.pointsCount && { key: 'points', icon: <Hash />, label: t('points'), value: number(route.pointsCount) },
    ] as (Tile | false | null | undefined | 0)[]
  ).filter((tile): tile is Tile => Boolean(tile));

  return (
    <dl className="-mx-4 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border bg-card px-4 py-3 sm:mx-0 sm:grid-cols-3 sm:rounded-lg sm:border-x">
      {tiles.map((tile) => (
        <div key={tile.key} className="min-w-0">
          <dt className="flex items-center gap-1 text-xs text-muted-foreground [&_svg]:size-3.5">
            <span aria-hidden="true">{tile.icon}</span>
            {tile.label}
          </dt>
          <dd className="text-xl font-bold leading-tight tabular">{tile.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Estimated time per sport, with "set by the author" for manual ones. */
export function RouteEstimates({ sports }: { sports: readonly RouteSport[] }) {
  const t = useTranslations('routes.estimates');
  const sportsT = useTranslations('sports');
  return (
    <ul className="divide-y divide-border" aria-label={t('title')}>
      {sports.map((s) => (
        <li key={s.sport} className="flex min-h-12 flex-wrap items-center gap-3 py-2">
          <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
          <span className="inline-flex items-center gap-1.5 font-black tabular">
            <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
            {s.estimatedMinutes === null ? t('none') : formatRouteMinutes(s.estimatedMinutes)}
          </span>
          {s.estimatedMinutes !== null && (
            <span className="text-sm text-muted-foreground">{s.estimateIsManual ? t('manual') : t('auto')}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
