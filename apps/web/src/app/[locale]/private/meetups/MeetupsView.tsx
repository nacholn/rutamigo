'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  Compass,
  History,
  Route as RouteIcon,
  Search,
  UsersRound,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { MeetupDayGroups } from '@/components/meetups/MeetupDayGroups';
import { MeetupFilters } from '@/components/meetups/MeetupFilters';
import { ListEmptyState, ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { Tabs } from '@/components/ui/Tabs';
import { usePagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { useUrlParam } from '@/hooks/useUrlParam';
import { privateRoutesPath } from '@/lib/routes';
import {
  MEETUPS_TABS,
  MEETUP_FILTER_DEFAULTS,
  MY_GROUPS_PARAM,
  MY_GROUPS_VALUE,
  browserTimeZone,
  meetupsTabParams,
  newMeetupPath,
  privateMeetupPath,
  readMeetupsTab,
  readMyGroups,
  type MeetupsTab,
} from '@/lib/meetups';

/**
 * Meetups: Upcoming (filters in the URL), Going (signed up or waiting), Organised (cancelled
 * ones too) and Past. Grouped by day in the viewer's zone, with infinite scroll.
 */
export function MeetupsView() {
  const t = useTranslations('meetups');
  const routesT = useTranslations('routes');
  const locale = useLocale();
  const searchParams = useSearchParams();
  const tab = readMeetupsTab(searchParams.get('tab'));

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={privateRoutesPath(locale)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
          >
            <RouteIcon className="size-4" aria-hidden="true" />
            {routesT('title')}
          </Link>
          <Link href={newMeetupPath(locale)} className={buttonClass('sun')}>
            <CalendarPlus aria-hidden="true" />
            {t('create')}
          </Link>
        </div>
      </div>

      <MeetupsTabs active={tab} />

      <MeetupsList tab={tab} className="mt-6" />
    </div>
  );
}

/**
 * The body of one meetups tab: filters (Upcoming only, with the "My groups" quick filter) and
 * the day-grouped list with its empty states. Also the Meetups tab of Explore.
 */
export function MeetupsList({ tab, className }: { tab: MeetupsTab; className?: string }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const filters = useUrlFilters(MEETUP_FILTER_DEFAULTS);
  const [myGroupsParam, setMyGroupsParam] = useUrlParam(MY_GROUPS_PARAM);
  const myGroups = readMyGroups(myGroupsParam);
  const params = useMemo(
    () => meetupsTabParams(tab, filters.applied, timeZone, myGroups),
    [tab, filters.applied, timeZone, myGroups]
  );
  const list = usePagedList<MeetupSummary>('/api/private/meetups', params);

  const empty = () => {
    if (tab === 'upcoming' && myGroups) {
      return (
        <ListEmptyState
          icon={<UsersRound />}
          title={t('empty.myGroups.title')}
          body={t('empty.myGroups.body')}
          action={
            <Link href={`/${locale}/private/groups?tab=discover`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('empty.myGroups.action')}
            </Link>
          }
        />
      );
    }
    if (tab === 'upcoming' && filters.hasApplied) {
      return (
        <ListEmptyState
          icon={<Search />}
          title={t('empty.noResults.title')}
          body={t('empty.noResults.body')}
        />
      );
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
    return (
      <ListEmptyState
        icon={<History />}
        title={t('empty.past.title')}
        body={t('empty.past.body')}
      />
    );
  };

  return (
    <div className={cn('space-y-6', className)}>
      {tab === 'upcoming' && (
        <MeetupFilters
          filters={filters}
          idPrefix="meetups-filter"
          timeZone={timeZone}
          quickFilters={
            <button
              type="button"
              aria-pressed={myGroups}
              onClick={() => setMyGroupsParam(myGroups ? null : MY_GROUPS_VALUE)}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition-colors',
                myGroups
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              )}
            >
              {myGroups ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <UsersRound className="size-4" aria-hidden="true" />
              )}
              {t('filters.myGroups')}
            </button>
          }
        />
      )}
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
  );
}

function MeetupsTabs({ active }: { active: MeetupsTab }) {
  const t = useTranslations('meetups');
  const pathname = usePathname();
  return (
    <Tabs
      className="mt-6"
      aria-label={t('tabsLabel')}
      active={active}
      items={MEETUPS_TABS.map((tab) => ({ id: tab, label: t(`tabs.${tab}`) }))}
      hrefFor={(tab) => (tab === 'upcoming' ? pathname : `${pathname}?tab=${tab}`)}
    />
  );
}
