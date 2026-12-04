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
import { Tabs } from '@/components/ui/Tabs';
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

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <NewRouteLink locale={locale} />
      </div>

      <RoutesTabs active={tab} />

      <RoutesBrowser tab={tab} className="mt-6" />
    </div>
  );
}

function NewRouteLink({ locale }: { locale: string }) {
  const t = useTranslations('routes');
  return (
    <Link href={newRoutePath(locale)} className={buttonClass('sun')}>
      <Plus aria-hidden="true" />
      {t('create')}
    </Link>
  );
}

/** The body of one routes tab: filters and the list with its empty states. Also Explore's Routes tab. */
export function RoutesBrowser({ tab, className }: { tab: RoutesTab; className?: string }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const filters = useUrlFilters(ROUTE_FILTER_DEFAULTS);
  const params = useMemo(() => routeSearchParams(filters.applied, tab), [filters.applied, tab]);
  const list = usePagedList<RouteSummary>('/api/private/routes', params);
  const create = <NewRouteLink locale={locale} />;

  const empty = filters.hasApplied ? (
    <ListEmptyState icon={<Search />} title={t('empty.noResults.title')} body={t('empty.noResults.body')} />
  ) : tab === 'mine' ? (
    <ListEmptyState icon={<RouteIcon />} title={t('empty.mine.title')} body={t('empty.mine.body')} action={create} />
  ) : (
    <ListEmptyState icon={<Compass />} title={t('empty.explore.title')} body={t('empty.explore.body')} action={create} />
  );

  return (
    <div className={cn('space-y-6', className)}>
      <RouteFilters filters={filters} idPrefix="routes-filter" />
      <RouteList list={list} label={t(`tabs.${tab}`)} empty={empty} hrefOf={(r) => privateRoutePath(locale, r.slug)} />
    </div>
  );
}

function RoutesTabs({ active }: { active: RoutesTab }) {
  const t = useTranslations('routes');
  const pathname = usePathname();
  return (
    <Tabs
      className="mt-6"
      aria-label={t('tabsLabel')}
      active={active}
      items={ROUTES_TABS.map((tab) => ({ id: tab, label: t(`tabs.${tab}`) }))}
      hrefFor={(tab) => (tab === 'explore' ? pathname : `${pathname}?tab=${tab}`)}
    />
  );
}
