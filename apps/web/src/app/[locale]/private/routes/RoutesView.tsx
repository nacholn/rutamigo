'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Compass, Plus, Route as RouteIcon, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { RouteSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { RouteFilters } from '@/components/routes/RouteFilters';
import { RouteList } from '@/components/routes/RouteList';
import { ListEmptyState } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import {
  ROUTES_TABS,
  ROUTE_FILTER_DEFAULTS,
  newRoutePath,
  privateRoutePath,
  readRoutesTab,
  routeSearchParams,
  type RoutesTab,
} from '@/lib/routes';

/**
 * Routes: Explore (published ones, filters in the URL) and Mine (`?tab=mine`, also unpublished).
 * Infinite scroll; "New route" in the header.
 */
export function RoutesView() {
  const t = useTranslations('routes');
  const locale = useLocale();
  const searchParams = useSearchParams();
  const tab = readRoutesTab(searchParams.get('tab'));
  const filters = useUrlFilters(ROUTE_FILTER_DEFAULTS);
  const params = useMemo(() => routeSearchParams(filters.applied, tab), [filters.applied, tab]);
  const list = usePagedList<RouteSummary>('/api/private/routes', params);
  const create = (
    <Link href={newRoutePath(locale)} className={buttonClass('sun')}>
      <Plus aria-hidden="true" />
      {t('create')}
    </Link>
  );

  const empty = filters.hasApplied ? (
    <ListEmptyState icon={<Search />} title={t('empty.noResults.title')} body={t('empty.noResults.body')} />
  ) : tab === 'mine' ? (
    <ListEmptyState icon={<RouteIcon />} title={t('empty.mine.title')} body={t('empty.mine.body')} action={create} />
  ) : (
    <ListEmptyState icon={<Compass />} title={t('empty.explore.title')} body={t('empty.explore.body')} action={create} />
  );

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        {create}
      </div>

      <RoutesTabs active={tab} />

      <div className="mt-6 space-y-6">
        <RouteFilters filters={filters} idPrefix="routes-filter" />
        <RouteList list={list} label={t(`tabs.${tab}`)} empty={empty} hrefOf={(r) => privateRoutePath(locale, r.slug)} />
      </div>
    </div>
  );
}

function RoutesTabs({ active }: { active: RoutesTab }) {
  const t = useTranslations('routes');
  const pathname = usePathname();
  return (
    <nav aria-label={t('tabsLabel')} className="mt-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 rounded-full bg-muted p-1">
        {ROUTES_TABS.map((tab) => (
          <li key={tab} className="flex-1">
            <Link
              href={tab === 'explore' ? pathname : `${pathname}?tab=${tab}`}
              replace
              scroll={false}
              aria-current={tab === active ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
                tab === active ? 'bg-ink text-paper shadow-card' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(`tabs.${tab}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
