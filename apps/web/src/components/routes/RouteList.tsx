'use client';

import type { ReactNode } from 'react';
import type { RouteSummary } from '@rutamigo/config';
import { ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import type { PagedList } from '@/hooks/usePagedList';
import { RouteCard } from './RouteCard';

/** A paged list of RouteCards with its loading, error and empty states (infinite scroll). */
export function RouteList({
  list,
  label,
  empty,
  hrefOf,
}: {
  list: PagedList<RouteSummary>;
  label: string;
  empty: ReactNode;
  hrefOf: (route: RouteSummary) => string;
}) {
  if (list.status === 'loading' || list.status === 'idle') return <ListSkeleton />;
  if (list.status === 'error') return <ListErrorState onRetry={list.retry} />;
  if (list.items.length === 0) return <>{empty}</>;
  return (
    <ListGrid
      label={label}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      onLoadMore={list.loadMore}
      loadMoreError={list.loadMoreError}
      onRetry={list.retry}
    >
      {list.items.map((route) => (
        <RouteCard key={route.id} route={route} href={hrefOf(route)} />
      ))}
    </ListGrid>
  );
}
