'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarDays, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { ExploreEmpty, ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { browserTimeZone, privateMeetupPath } from '@/lib/meetups';
import { MeetupCard } from './MeetupCard';

const GOING = { going: true };

/** Explore: the next three meetups I'm going to (GET /meetups?going=true&limit=3). */
export function MyNextMeetups() {
  const t = useTranslations('meetups.home');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const list = usePagedList<MeetupSummary>('/api/private/meetups', GOING, { pageSize: 3 });

  return (
    <ExploreSection
      id="my-next-meetups"
      icon={<CalendarDays />}
      title={t('title')}
      seeAll={{ href: `/${locale}/private/meetups?tab=going`, label: t('seeAll') }}
    >
      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={1} />
      ) : list.status === 'error' ? (
        <ExploreError onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        <ExploreEmpty
          text={t('empty')}
          action={
            <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
              <Search aria-hidden="true" />
              {t('find')}
            </Link>
          }
        />
      ) : (
        <ListGrid label={t('title')}>
          {list.items.map((m) => (
            <MeetupCard key={m.id} meetup={m} href={privateMeetupPath(locale, m.id)} timeZone={timeZone} />
          ))}
        </ListGrid>
      )}
    </ExploreSection>
  );
}
