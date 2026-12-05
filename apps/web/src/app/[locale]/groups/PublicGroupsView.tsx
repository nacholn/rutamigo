'use client';

import Link from 'next/link';
import { Compass, MapPin, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { publicPath, type GroupSummary } from '@rutamigo/config';
import { GroupCard } from '@/components/groups/GroupCard';
import { GroupFilters } from '@/components/groups/GroupFilters';
import { PublicJoinCta } from '@/components/groups/PublicJoinCta';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { usePagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { GROUP_FILTER_DEFAULTS, groupSearchParams, publicGroupPath } from '@/lib/groups';

/** Public groups (GET /api/public/groups): the same filters as Discover, kept in the URL. */
export function PublicGroupsView() {
  const t = useTranslations('groups');
  const locale = useLocale();
  const filters = useUrlFilters(GROUP_FILTER_DEFAULTS);
  const list = usePagedList<GroupSummary>('/api/public/groups', groupSearchParams(filters.applied));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-3xl font-black sm:text-5xl">{t('public.title')}</h1>
        <p className="mt-2 max-w-2xl text-lg text-muted-foreground">{t('public.subtitle')}</p>
        <Link
          href={publicPath(locale, 'cities')}
          className="mt-3 inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline"
        >
          <MapPin className="size-4" aria-hidden="true" />
          {t('cities.browse')}
        </Link>
      </div>

      <GroupFilters filters={filters} idPrefix="public-groups-filter" />

      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton />
      ) : list.status === 'error' ? (
        <ListErrorState onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        filters.hasApplied ? (
          <ListEmptyState icon={<Search />} title={t('discover.noResults.title')} body={t('public.noResultsBody')} />
        ) : (
          <ListEmptyState icon={<Compass />} title={t('discover.empty.title')} body={t('public.emptyBody')} />
        )
      ) : (
        <ListGrid
          label={t('discover.resultsLabel')}
          hasMore={list.hasMore}
          loadingMore={list.loadingMore}
          onLoadMore={list.loadMore}
          loadMoreError={list.loadMoreError}
          onRetry={list.retry}
        >
          {list.items.map((group) => (
            <GroupCard key={group.id} group={group} href={publicGroupPath(locale, group.slug)} />
          ))}
        </ListGrid>
      )}

      <PublicJoinCta />
    </div>
  );
}
