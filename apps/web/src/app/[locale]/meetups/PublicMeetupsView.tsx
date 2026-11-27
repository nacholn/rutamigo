'use client';

import { useMemo } from 'react';
import { CalendarDays, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { PublicMeetupSummary } from '@rutamigo/config';
import { MeetupDayGroups } from '@/components/meetups/MeetupDayGroups';
import { MeetupFilters } from '@/components/meetups/MeetupFilters';
import { PublicMeetupCta } from '@/components/meetups/PublicMeetupCta';
import { ListEmptyState, ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { usePagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { MEETUP_FILTER_DEFAULTS, browserTimeZone, meetupFilterParams, publicMeetupPath } from '@/lib/meetups';

/** Public meetups (GET /api/public/meetups): the Upcoming filters, kept in the URL. */
export function PublicMeetupsView() {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const filters = useUrlFilters(MEETUP_FILTER_DEFAULTS);
  const params = useMemo(() => meetupFilterParams(filters.applied, timeZone), [filters.applied, timeZone]);
  const list = usePagedList<PublicMeetupSummary>('/api/public/meetups', params);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-3xl font-black sm:text-5xl">{t('public.title')}</h1>
        <p className="mt-2 max-w-2xl text-lg text-muted-foreground">{t('public.subtitle')}</p>
      </div>

      <MeetupFilters filters={filters} idPrefix="public-meetups-filter" timeZone={timeZone} />

      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton />
      ) : list.status === 'error' ? (
        <ListErrorState onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        filters.hasApplied ? (
          <ListEmptyState icon={<Search />} title={t('empty.noResults.title')} body={t('empty.noResults.body')} />
        ) : (
          <ListEmptyState icon={<CalendarDays />} title={t('empty.upcoming.title')} body={t('public.emptyBody')} />
        )
      ) : (
        <MeetupDayGroups
          items={list.items}
          hrefOf={(m) => publicMeetupPath(locale, m.slug)}
          timeZone={timeZone}
          label={t('public.title')}
          hasMore={list.hasMore}
          loadingMore={list.loadingMore}
          onLoadMore={list.loadMore}
          loadMoreError={list.loadMoreError}
          onRetry={list.retry}
        />
      )}

      <PublicMeetupCta />
    </div>
  );
}
