'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarClock, CalendarDays, CalendarPlus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { GroupSection } from '@/components/groups/GroupStates';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { browserTimeZone, newMeetupPath, privateMeetupPath } from '@/lib/meetups';
import { MeetupCard } from './MeetupCard';

const PAGE = 6;

/**
 * The group page's "Next meetup" (the first upcoming one) and "Group meetups" (the rest, with
 * "load more"), from GET /api/private/meetups?groupId=. Members get a "Create meetup" CTA.
 */
export function GroupMeetupsSection({ groupId, groupSlug, isMember }: { groupId: string; groupSlug: string; isMember: boolean }) {
  const t = useTranslations('groups');
  const meetupsT = useTranslations('meetups');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const params = useMemo(() => ({ groupId }), [groupId]);
  const list = usePagedList<MeetupSummary>('/api/private/meetups', params, { pageSize: PAGE });
  const [next, ...rest] = list.items;
  const create = isMember ? (
    <Link href={newMeetupPath(locale, groupSlug)} className={buttonClass('sun')}>
      <CalendarPlus aria-hidden="true" />
      {meetupsT('create')}
    </Link>
  ) : undefined;

  if (list.status === 'loading' || list.status === 'idle') {
    return (
      <GroupSection title={t('nextMeetup.title')}>
        <ListSkeleton count={1} />
      </GroupSection>
    );
  }
  if (list.status === 'error') {
    return (
      <GroupSection title={t('nextMeetup.title')}>
        <ListErrorState onRetry={list.retry} />
      </GroupSection>
    );
  }

  return (
    <>
      <GroupSection title={t('nextMeetup.title')}>
        {next ? (
          <MeetupCard meetup={next} href={privateMeetupPath(locale, next.id)} timeZone={timeZone} />
        ) : (
          <ListEmptyState
            headingLevel={3}
            className="border-none px-0 py-4 shadow-none"
            icon={<CalendarClock />}
            title={t('nextMeetup.emptyTitle')}
            body={t('nextMeetup.emptyBody')}
            action={create}
          />
        )}
      </GroupSection>

      {next && (
        <GroupSection title={t('meetups.title')}>
          {rest.length === 0 ? (
            <ListEmptyState
              headingLevel={3}
              className="border-none px-0 py-4 shadow-none"
              icon={<CalendarDays />}
              title={t('meetups.emptyTitle')}
              body={t('meetups.emptyBody')}
            />
          ) : (
            <ListGrid
              className="md:grid-cols-1 lg:grid-cols-2"
              label={t('meetups.title')}
              hasMore={list.hasMore}
              loadingMore={list.loadingMore}
              onLoadMore={list.loadMore}
              loadMoreError={list.loadMoreError}
              onRetry={list.retry}
            >
              {rest.map((m) => (
                <MeetupCard key={m.id} meetup={m} href={privateMeetupPath(locale, m.id)} timeZone={timeZone} />
              ))}
            </ListGrid>
          )}
        </GroupSection>
      )}
    </>
  );
}
