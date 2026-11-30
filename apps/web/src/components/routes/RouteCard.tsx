'use client';

import type { ReactNode } from 'react';
import { MapPin, Repeat, Route as RouteIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatRouteMinutes, type RouteSummary } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { ListCardShell } from '@/components/ui/ListCardShell';

/** What a card needs (lists, group routes, the picker). */
export type RouteCardData = Pick<
  RouteSummary,
  'slug' | 'title' | 'municipality' | 'distanceKm' | 'elevationGainM' | 'elevationLossM' | 'routeType' | 'difficulty' | 'sports' | 'mainImagePathBase'
> &
  Partial<Pick<RouteSummary, 'isPublished' | 'distanceFromKm'>>;

/** "12,5 km · +640 m · −610 m" (the parts that exist). */
export function useRouteFacts() {
  const t = useTranslations('routes.card');
  const locale = useLocale();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  return (route: Pick<RouteSummary, 'distanceKm' | 'elevationGainM' | 'elevationLossM'>) =>
    [
      route.distanceKm !== null ? t('distance', { km: number(route.distanceKm) }) : null,
      route.elevationGainM !== null ? t('gain', { m: number(route.elevationGainM) }) : null,
      route.elevationLossM !== null ? t('loss', { m: number(route.elevationLossM) }) : null,
    ].filter((v): v is string => v !== null);
}

/**
 * The one route card (lists, group routes, picker) on ListCardShell: map preview or first
 * photo, sports with their estimated time, circular chip, title, town, distance and elevation.
 */
export function RouteCard({
  route,
  href,
  action,
  footer,
  highlighted,
}: {
  route: RouteCardData;
  href: string;
  action?: ReactNode;
  footer?: ReactNode;
  highlighted?: boolean;
}) {
  const t = useTranslations('routes');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const facts = useRouteFacts();

  const subtitle = [
    route.municipality.name,
    ...facts(route),
    route.difficulty ? levelsT(route.difficulty) : null,
    route.distanceFromKm !== null && route.distanceFromKm !== undefined ? t('card.away', { km: Math.round(route.distanceFromKm) }) : null,
  ].filter((v): v is string => Boolean(v));

  return (
    <ListCardShell
      href={href}
      title={route.title}
      thumbnail={
        route.mainImagePathBase ? (
          <ResponsiveImage pathBase={route.mainImagePathBase} alt="" size="small" sizes="96px" className="absolute inset-0 size-full" />
        ) : (
          <RouteIcon />
        )
      }
      thumbnailClassName="bg-sport-trail-soft text-sport-trail-strong"
      meta={
        <>
          {route.sports.map((s) => (
            <SportBadge key={s.sport} sport={s.sport}>
              {sportsT(`${s.sport}.name`)}
              {s.estimatedMinutes !== null && <span className="tabular"> · {formatRouteMinutes(s.estimatedMinutes)}</span>}
            </SportBadge>
          ))}
          {route.routeType === 'circular' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary-soft px-2.5 py-0.5 text-xs font-bold text-secondary">
              <Repeat className="size-3.5" aria-hidden="true" />
              {t('card.circular')}
            </span>
          )}
          {route.isPublished === false && (
            <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-bold text-foreground">{t('card.unpublished')}</span>
          )}
        </>
      }
      subtitle={
        <span className="flex min-w-0 items-center gap-1">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate tabular">{subtitle.join(' · ')}</span>
        </span>
      }
      action={action}
      footer={footer}
      highlighted={highlighted}
    />
  );
}
