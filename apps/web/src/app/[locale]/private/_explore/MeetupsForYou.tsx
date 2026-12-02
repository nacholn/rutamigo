'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarHeart, Plus, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary, Profile } from '@rutamigo/config';
import { ExploreEmpty, ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { FeedMeetupCard } from '@/components/feed/FeedMeetupCard';
import { FeedList, FeedPanel, FeedSkeleton } from '@/components/feed/FeedList';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import {
  EXPLORE_FETCH_SIZE,
  EXPLORE_GROUP_MEETUPS_PARAMS,
  EXPLORE_SHOW,
  exploreGroupMeetupsHref,
  exploreNearParams,
  exploreSeeAllHref,
  profileSports,
  sharesSport,
  type ExploreMeetupsSource,
} from '@/lib/home';
import { browserTimeZone, newMeetupPath, privateMeetupPath } from '@/lib/meetups';
import { CompleteTownCta } from './CompleteTownCta';

const notMineYet = (m: MeetupSummary) => m.myStatus === null && !m.isOrganizer;

/**
 * Explore "Meetups for you" (FEATURE_HOME.md): first the upcoming meetups of my groups I have
 * not joined (`myGroups=true&excludeGoing=true`). When that brings nothing (no groups, nothing
 * planned, or an older API that refuses it) the same section shows meetups around my town
 * instead (near + 25 km; `sport` with one sport, else filtered here to mine). The heading stays;
 * a line under it says which one it is. Ones I joined or organise are in "My next meetups".
 */
export function MeetupsForYou({ profile }: { profile: Pick<Profile, 'municipality' | 'sports'> }) {
  const t = useTranslations('private.home.nearby');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);

  const groupList = usePagedList<MeetupSummary>(
    '/api/private/meetups',
    EXPLORE_GROUP_MEETUPS_PARAMS,
    {
      pageSize: EXPLORE_FETCH_SIZE,
    }
  );
  const groupItems = useMemo(
    () => groupList.items.filter(notMineYet).slice(0, EXPLORE_SHOW),
    [groupList.items]
  );
  const source: ExploreMeetupsSource | null =
    groupList.status === 'ready' && groupItems.length > 0
      ? 'groups'
      : groupList.status === 'ready' || groupList.status === 'error'
        ? 'near'
        : null;

  const nearParams = useMemo(
    () => (source === 'near' ? exploreNearParams(profile, 'meetups') : null),
    [source, profile]
  );
  const nearList = usePagedList<MeetupSummary>('/api/private/meetups', nearParams, {
    pageSize: EXPLORE_FETCH_SIZE,
  });
  const mine = useMemo(() => profileSports(profile), [profile]);
  const nearItems = useMemo(
    () =>
      nearList.items
        .filter((m) => notMineYet(m) && sharesSport([m.sport], mine))
        .slice(0, EXPLORE_SHOW),
    [nearList.items, mine]
  );

  const town = profile.municipality?.name ?? null;
  const subtitle =
    source === 'groups'
      ? t('fromGroups')
      : source === 'near' && town
        ? t('nearTown', { town })
        : null;
  const seeAll =
    source === 'groups'
      ? { href: exploreGroupMeetupsHref(locale), label: t('seeAll') }
      : source === 'near' && nearParams
        ? { href: exploreSeeAllHref(locale, 'meetups', profile), label: t('seeAll') }
        : null;

  const list = (items: MeetupSummary[]) => (
    <FeedList label={t('title')}>
      {items.map((m) => (
        <FeedMeetupCard
          key={m.id}
          meetup={m}
          href={privateMeetupPath(locale, m.id)}
          timeZone={timeZone}
        />
      ))}
    </FeedList>
  );

  return (
    <ExploreSection
      id="meetups-for-you"
      icon={<CalendarHeart />}
      title={t('title')}
      subtitle={subtitle}
      seeAll={seeAll}
      variant="feed"
    >
      {source === null ? (
        <FeedSkeleton />
      ) : source === 'groups' ? (
        list(groupItems)
      ) : !nearParams ? (
        <FeedPanel>
          <CompleteTownCta />
        </FeedPanel>
      ) : nearList.status === 'loading' || nearList.status === 'idle' ? (
        <FeedSkeleton />
      ) : nearList.status === 'error' ? (
        <FeedPanel>
          <ExploreError onRetry={nearList.retry} />
        </FeedPanel>
      ) : nearItems.length === 0 ? (
        <FeedPanel>
          <ExploreEmpty
            text={t('empty')}
            action={
              <div className="flex flex-wrap gap-2">
                <Link href={newMeetupPath(locale)} className={buttonClass('sun')}>
                  <Plus aria-hidden="true" />
                  {t('create')}
                </Link>
                <Link href={`/${locale}/private/meetups`} className={buttonClass('outline')}>
                  <Search aria-hidden="true" />
                  {t('search')}
                </Link>
              </div>
            }
          />
        </FeedPanel>
      ) : (
        list(nearItems)
      )}
    </ExploreSection>
  );
}
