'use client';

import { Children, useEffect, type ReactNode } from 'react';
import { CloudOff, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { Button } from '@/components/ui/form';
import { useInView } from '@/hooks/useInView';

/*
 * Columns follow the list's own width (container queries), not the viewport: the same list
 * is 3 columns on a full page and 1 in a side rail of the home feed.
 */
const GRID_CLASSES = 'grid grid-cols-1 gap-2 @2xl:grid-cols-2 @4xl:grid-cols-3';

export interface ListGridProps {
  children: ReactNode;
  className?: string;
  /** Accessible name of the list (e.g. "Meetups"). */
  label?: string;
  /** With `onLoadMore`: a sentinel loads the next page on scroll, plus a "Load more" button. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** Error of the last "load more": shows an inline retry and pauses infinite scroll. */
  loadMoreError?: string | null;
  onRetry?: () => void;
}

/**
 * The 1/2/3-column grid of every private list (by container width), as a <ul> (each child becomes an <li>).
 * Pair it with usePagedList: `hasMore`, `loadingMore`, `onLoadMore={list.loadMore}`,
 * `loadMoreError`, `onRetry={list.retry}`.
 */
export function ListGrid({
  children,
  className,
  label,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  loadMoreError = null,
  onRetry,
}: ListGridProps) {
  const t = useTranslations('lists');
  const common = useTranslations('common');
  const [sentinelRef, inView] = useInView({ rootMargin: '0px 0px 400px 0px' });
  const canLoad = Boolean(onLoadMore) && hasMore && !loadingMore && !loadMoreError;

  // Still in view after a page arrived (short pages, tall screens): keeps loading.
  useEffect(() => {
    if (inView && canLoad) onLoadMore?.();
  }, [inView, canLoad, onLoadMore]);

  return (
    <div className="@container">
      <ul className={cn(GRID_CLASSES, className)} aria-label={label} aria-busy={loadingMore || undefined}>
        {Children.map(children, (child) =>
          child === null || child === undefined || child === false ? null : (
            // Children.map keys each <li> after its child's own key.
            <li className="min-w-0">
              {child}
            </li>
          )
        )}
      </ul>

      {loadMoreError ? (
        <div role="alert" className="mt-6 flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-destructive">{t('loadMoreError')}</p>
          {onRetry && (
            <Button variant="outline" onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              {common('retry')}
            </Button>
          )}
        </div>
      ) : (
        onLoadMore &&
        hasMore && (
          <>
            <div ref={sentinelRef} aria-hidden="true" className="h-px" data-testid="list-sentinel" />
            <LoadMoreButton
              onClick={onLoadMore}
              loading={loadingMore}
              label={t('loadMore')}
              loadingLabel={t('loadingMore')}
            />
          </>
        )
      )}
    </div>
  );
}

/** Placeholder cards while a list loads. */
export function ListSkeleton({ count = 6, label }: { count?: number; label?: string }) {
  const t = useTranslations('common');
  return (
    <div role="status" aria-busy="true" className="@container">
      <span className="sr-only">{label ?? t('loading')}</span>
      <div className={GRID_CLASSES}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-lg border border-border bg-card" aria-hidden="true" />
        ))}
      </div>
    </div>
  );
}

/** "Load more" under a list: full width on mobile, compact from md up. */
export function LoadMoreButton({
  onClick,
  loading = false,
  label,
  loadingLabel,
}: {
  onClick: () => void;
  loading?: boolean;
  label: string;
  loadingLabel: string;
}) {
  return (
    <div className="mt-4 flex justify-center">
      <Button variant="outline" onClick={onClick} loading={loading} className="w-full md:w-auto md:px-10">
        {loading ? loadingLabel : label}
      </Button>
    </div>
  );
}

export interface ListEmptyStateProps {
  icon: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
  /** Heading level of the title (h2 on a page of its own, h3 inside a section). */
  headingLevel?: 2 | 3;
  className?: string;
}

/** Empty list (or "coming soon"): icon in a circle, title, one line of help, optional action. */
export function ListEmptyState({ icon, title, body, action, headingLevel = 2, className }: ListEmptyStateProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className={cn('rounded-lg border border-border bg-card px-6 py-8 text-center', className)}>
      <div
        className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-secondary-soft text-secondary [&_svg]:size-8"
        aria-hidden="true"
      >
        {icon}
      </div>
      <Heading className="text-lg font-bold text-card-foreground">{title}</Heading>
      {body && <p className="mx-auto mt-2 max-w-md text-muted-foreground">{body}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** The first page failed: friendly message and Retry. */
export function ListErrorState({ onRetry, title, body }: { onRetry: () => void; title?: string; body?: string }) {
  const t = useTranslations('lists');
  const common = useTranslations('common');
  return (
    <div role="alert">
      <ListEmptyState
        icon={<CloudOff />}
        title={title ?? t('errorTitle')}
        body={body ?? t('errorBody')}
        action={
          <Button variant="outline" onClick={onRetry}>
            <RotateCw aria-hidden="true" />
            {common('retry')}
          </Button>
        }
      />
    </div>
  );
}
