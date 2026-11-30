'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Plus, Route as RouteIcon, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { Profile, RouteSummary } from '@rutamigo/config';
import { ExploreEmpty, ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { RouteCard } from '@/components/routes/RouteCard';
import { ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { EXPLORE_RADIUS_KM, EXPLORE_SHOW } from '@/lib/home';
import { newRoutePath, privateRoutePath, privateRoutesPath } from '@/lib/routes';

/** Explore: routes starting around my town (the entry point to Routes; no tab of its own). */
export function RoutesNearby({ profile }: { profile: Pick<Profile, 'municipality'> }) {
  const t = useTranslations('routes.explore');
  const locale = useLocale();
  const town = profile.municipality?.id ?? null;
  const params = useMemo(() => (town ? { near: town, radiusKm: String(EXPLORE_RADIUS_KM) } : {}), [town]);
  const list = usePagedList<RouteSummary>('/api/private/routes', params, { pageSize: EXPLORE_SHOW });
  const all = privateRoutesPath(locale);
  const seeAll = town ? `${all}?municipality=${encodeURIComponent(town)}&radius=${EXPLORE_RADIUS_KM}` : all;

  return (
    <ExploreSection id="routes" icon={<RouteIcon />} title={town ? t('title') : t('titleAll')} seeAll={{ href: seeAll, label: t('seeAll') }}>
      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={EXPLORE_SHOW} />
      ) : list.status === 'error' ? (
        <ExploreError onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        <ExploreEmpty
          text={t('empty')}
          action={
            <div className="flex flex-wrap gap-2">
              <Link href={newRoutePath(locale)} className={buttonClass('sun')}>
                <Plus aria-hidden="true" />
                {t('create')}
              </Link>
              <Link href={all} className={buttonClass('outline')}>
                <Search aria-hidden="true" />
                {t('search')}
              </Link>
            </div>
          }
        />
      ) : (
        <ListGrid label={t('title')}>
          {list.items.map((r) => (
            <RouteCard key={r.id} route={r} href={privateRoutePath(locale, r.slug)} />
          ))}
        </ListGrid>
      )}
    </ExploreSection>
  );
}
