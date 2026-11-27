'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { CalendarDays, CalendarPlus, Compass, History, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { MeetupDayGroups } from '@/components/meetups/MeetupDayGroups';
import { MeetupFilters } from '@/components/meetups/MeetupFilters';
import { ListEmptyState, ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import {
  MEETUPS_TABS,
  MEETUP_FILTER_DEFAULTS,
  browserTimeZone,
  meetupsTabParams,
  newMeetupPath,
  privateMeetupPath,
  readMeetupsTab,
  type MeetupsTab,
} from '@/lib/meetups';

/**
 * Meetups: Upcoming (filters in the URL), Going (signed up or waiting), Organised (cancelled
 * ones too) and Past. Grouped by day in the viewer's zone, with infinite scroll.
 */
export function MeetupsView() {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const searchParams = useSearchParams();
  const tab = readMeetupsTab(searchParams.get('tab'));
  const timeZone = useMemo(browserTimeZone, []);
  const filters = useUrlFilters(MEETUP_FILTER_DEFAULTS);
  const params = useMemo(() => meetupsTabParams(tab, filters.applied, timeZone), [tab, filters.applied, timeZone]);
  const list = usePagedList<MeetupSummary>('/api/private/meetups', params);

  const empty = () => {
    if (tab === 'upcoming' && filters.hasApplied) {
      return <ListEmptyState icon={<Search />} title={t('empty.noResults.title')} body={t('empty.noResults.body')} />;
    }
    if (tab === 'upcoming') {
      return (
        <ListEmptyState
          icon={<CalendarDays />}
          title={t('empty.upcoming.title')}
          body={t('empty.upcoming.body')}
          action={
            <Link href={`/${locale}/private/groups?tab=discover`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('empty.upcoming.action')}
            </Link>
          }
        />
      );
    }
    if (tab === 'going') {
      return (
        <ListEmptyState
          icon={<CalendarDays />}
          title={t('empty.going.title')}
          body={t('empty.going.body')}
          action={
            <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
              <Search aria-hidden="true" />
              {t('empty.going.action')}
            </Link>
          }
        />
      );
    }
    if (tab === 'organised') {
      return (
        <ListEmptyState
          icon={<CalendarPlus />}
          title={t('empty.organised.title')}
          body={t('empty.organised.body')}
          action={
            <Link href={newMeetupPath(locale)} className={buttonClass('sun')}>
              <CalendarPlus aria-hidden="true" />
              {t('create')}
            </Link>
          }
        />
      );
    }
    return <ListEmptyState icon={<History />} title={t('empty.past.title')} body={t('empty.past.body')} />;
  };

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Link href={newMeetupPath(locale)} className={buttonClass('sun')}>
          <CalendarPlus aria-hidden="true" />
          {t('create')}
        </Link>
      </div>

      <MeetupsTabs active={tab} />

      <div className="mt-6 space-y-6">
        {tab === 'upcoming' && <MeetupFilters filters={filters} idPrefix="meetups-filter" timeZone={timeZone} />}
        {list.status === 'loading' || list.status === 'idle' ? (
          <ListSkeleton />
        ) : list.status === 'error' ? (
          <ListErrorState onRetry={list.retry} />
        ) : list.items.length === 0 ? (
          empty()
        ) : (
          <MeetupDayGroups
            items={list.items}
            hrefOf={(m) => privateMeetupPath(locale, m.id)}
            timeZone={timeZone}
            label={t(`tabs.${tab}`)}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
            loadMoreError={list.loadMoreError}
            onRetry={list.retry}
          />
        )}
      </div>
    </div>
  );
}

function MeetupsTabs({ active }: { active: MeetupsTab }) {
  const t = useTranslations('meetups');
  const pathname = usePathname();
  return (
    <nav aria-label={t('tabsLabel')} className="mt-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 rounded-full bg-muted p-1">
        {MEETUPS_TABS.map((tab) => (
          <li key={tab} className="flex-1">
            <Link
              href={tab === 'upcoming' ? pathname : `${pathname}?tab=${tab}`}
              replace
              scroll={false}
              aria-current={tab === active ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-bold transition-colors',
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
