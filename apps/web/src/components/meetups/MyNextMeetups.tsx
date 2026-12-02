'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarDays, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { ExploreEmpty, ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { FeedMeetupCard } from '@/components/feed/FeedMeetupCard';
import { FeedList, FeedPanel, FeedSkeleton } from '@/components/feed/FeedList';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { browserTimeZone, privateMeetupPath } from '@/lib/meetups';

const GOING = { going: true };

/** Home feed: the next three meetups I'm going to (GET /meetups?going=true&limit=3), as activity cards. */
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
      variant="feed"
    >
      {list.status === 'loading' || list.status === 'idle' ? (
        <FeedSkeleton count={1} />
      ) : list.status === 'error' ? (
        <FeedPanel>
          <ExploreError onRetry={list.retry} />
        </FeedPanel>
      ) : list.items.length === 0 ? (
        <FeedPanel>
          <ExploreEmpty
            text={t('empty')}
            action={
              <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
                <Search aria-hidden="true" />
                {t('find')}
              </Link>
            }
          />
        </FeedPanel>
      ) : (
        <FeedList label={t('title')}>
          {list.items.map((m) => (
            <FeedMeetupCard
              key={m.id}
              meetup={m}
              href={privateMeetupPath(locale, m.id)}
              timeZone={timeZone}
            />
          ))}
        </FeedList>
      )}
    </ExploreSection>
  );
}
