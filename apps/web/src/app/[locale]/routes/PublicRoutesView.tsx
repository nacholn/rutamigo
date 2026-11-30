'use client';

import { useMemo } from 'react';
import { Compass, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { RouteSummary } from '@rutamigo/config';
import { PublicRouteCta } from '@/components/routes/PublicRouteCta';
import { RouteFilters } from '@/components/routes/RouteFilters';
import { RouteList } from '@/components/routes/RouteList';
import { ListEmptyState } from '@/components/ui/ListGrid';
import { usePagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { ROUTE_FILTER_DEFAULTS, publicRoutePath, routeSearchParams } from '@/lib/routes';

/** Public routes (GET /api/public/routes): the same filters as the private list, kept in the URL. */
export function PublicRoutesView() {
  const t = useTranslations('routes');
  const locale = useLocale();
  const filters = useUrlFilters(ROUTE_FILTER_DEFAULTS);
  const params = useMemo(() => routeSearchParams(filters.applied), [filters.applied]);
  const list = usePagedList<RouteSummary>('/api/public/routes', params);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-3xl font-black sm:text-5xl">{t('public.title')}</h1>
        <p className="mt-2 max-w-2xl text-lg text-muted-foreground">{t('public.subtitle')}</p>
      </div>
      <RouteFilters filters={filters} idPrefix="public-routes-filter" />
      <RouteList
        list={list}
        label={t('resultsLabel')}
        hrefOf={(r) => publicRoutePath(locale, r.slug)}
        empty={
          filters.hasApplied ? (
            <ListEmptyState icon={<Search />} title={t('empty.noResults.title')} body={t('empty.noResults.body')} />
          ) : (
            <ListEmptyState icon={<Compass />} title={t('empty.explore.title')} body={t('public.emptyBody')} />
          )
        }
      />
      <PublicRouteCta />
    </div>
  );
}
