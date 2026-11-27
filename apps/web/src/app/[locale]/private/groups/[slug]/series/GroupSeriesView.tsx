'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarPlus, Compass, Repeat } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { isGroupManager, type GroupOverview, type MeetupSeriesSummary } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { GroupNotFound, GroupPageSkeleton } from '@/components/groups/GroupStates';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListCardShell } from '@/components/ui/ListCardShell';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useGroupOverview } from '@/hooks/useGroupOverview';
import { usePagedList } from '@/hooks/usePagedList';
import { privateGroupPath } from '@/lib/groups';
import { ruleSummary, seriesPath } from '@/lib/meetup-series';
import { browserTimeZone, formatMeetupShort, newMeetupPath } from '@/lib/meetups';
import { PausedChip } from '@/components/meetups/PausedChip';

/** /private/groups/[slug]/series: the group's recurring meetups (members; managers also see paused ones). */
export function GroupSeriesView({ slug }: { slug: string }) {
  const t = useTranslations('series');
  const groupsT = useTranslations('groups');
  const locale = useLocale();
  const { state, reload } = useGroupOverview(slug);
  const back = privateGroupPath(locale, slug);

  if (state.status === 'loading') return <GroupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('list.title')} backFallbackHref={`/${locale}/private/groups`} />
        <GroupNotFound
          action={
            <Link href={`/${locale}/private/groups?tab=discover`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {groupsT('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('list.title')} backFallbackHref={back} />
        <ListErrorState onRetry={() => void reload()} />
      </div>
    );
  }
  return <SeriesList overview={state.overview} />;
}

export function SeriesList({ overview }: { overview: GroupOverview }) {
  const t = useTranslations('series');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const active = overview.membership?.status === 'active';
  const manager = active && isGroupManager(overview.membership?.role);
  const params = useMemo(() => (active ? { groupId: overview.id } : null), [active, overview.id]);
  const list = usePagedList<MeetupSeriesSummary>('/api/private/meetup-series', params);
  const create = manager ? (
    <Link href={newMeetupPath(locale, overview.slug)} className={buttonClass('sun')}>
      <CalendarPlus aria-hidden="true" />
      {t('list.create')}
    </Link>
  ) : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <DetailSubheader title={t('list.title')} backFallbackHref={privateGroupPath(locale, overview.slug)} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('list.title')}</h1>
          <p className="mt-1 text-muted-foreground">{overview.name}</p>
        </div>
        {create}
      </div>

      {!active ? (
        <ListEmptyState icon={<Repeat />} title={t('list.membersOnly')} body={t('list.membersOnlyBody')} />
      ) : list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={2} />
      ) : list.status === 'error' ? (
        <ListErrorState onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        <ListEmptyState icon={<Repeat />} title={t('list.emptyTitle')} body={t(manager ? 'list.emptyManager' : 'list.emptyBody')} />
      ) : (
        <ListGrid
          className="md:grid-cols-1"
          label={t('list.title')}
          hasMore={list.hasMore}
          loadingMore={list.loadingMore}
          onLoadMore={list.loadMore}
          loadMoreError={list.loadMoreError}
          onRetry={list.retry}
        >
          {list.items.map((s) => (
            <ListCardShell
              key={s.id}
              href={seriesPath(locale, s.id)}
              title={s.title}
              thumbnail={<Repeat />}
              thumbnailClassName="bg-secondary-soft text-secondary"
              meta={
                <>
                  <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
                  {!s.isActive && <PausedChip />}
                  <span className="w-full truncate text-xs font-bold first-letter:uppercase">{ruleSummary(s.rule, locale, (k, v) => t(k, v))}</span>
                </>
              }
              subtitle={
                s.nextOccurrence
                  ? t('list.next', { when: formatMeetupShort(s.nextOccurrence.startsAt, locale, timeZone) })
                  : t('list.noNext')
              }
            />
          ))}
        </ListGrid>
      )}
    </div>
  );
}
