'use client';

import { Fragment, useEffect, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { CalendarPlus, Compass, MapPin, RotateCw, UserRoundSearch } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { FEED_DEFAULT_LIMIT, type FeedItem, type FeedTab, type Profile } from '@rutamigo/config';
import { ExploreError } from '@/components/explore/ExploreSection';
import { FeedItemCard } from '@/components/feed/FeedItemCards';
import { FeedPanel, FeedSkeleton } from '@/components/feed/FeedList';
import { LoadMoreButton } from '@/components/ui/ListGrid';
import { Button, buttonClass } from '@/components/ui/form';
import { useInView } from '@/hooks/useInView';
import { usePagedList } from '@/hooks/usePagedList';
import { exploreTabPath } from '@/lib/explore';
import { browserTimeZone, newMeetupPath } from '@/lib/meetups';
import { PeopleSection } from './PeopleSection';

/** On "Following", the people card goes after this many items. */
export const PEOPLE_CARD_AFTER = 3;

/**
 * The home's social feed (GET /api/private/feed?tab=…, docs/features/FEATURE_FEED.md): one
 * column of activity cards with infinite scroll (IntersectionObserver sentinel + "Load more"
 * fallback), skeleton, an empty state with a CTA per tab and Retry on errors. "Nearby" without
 * a town in the profile asks for it instead of fetching.
 */
export function HomeFeed({ tab, profile }: { tab: FeedTab; profile: Profile }) {
  const t = useTranslations('feed');
  const lists = useTranslations('lists');
  const common = useTranslations('common');
  const timeZone = useMemo(browserTimeZone, []);
  const noTown = tab === 'nearby' && !profile.municipality;
  const params = useMemo(() => (noTown ? null : { tab }), [noTown, tab]);
  const list = usePagedList<FeedItem>('/api/private/feed', params, { pageSize: FEED_DEFAULT_LIMIT });
  const [sentinelRef, inView] = useInView({ rootMargin: '0px 0px 600px 0px' });
  const canLoad = list.hasMore && !list.loadingMore && !list.loadMoreError;
  const { loadMore } = list;

  useEffect(() => {
    if (inView && canLoad) loadMore();
  }, [inView, canLoad, loadMore]);

  if (noTown) return <FeedEmpty tab="nearbyNoTown" />;
  if (list.status === 'loading' || list.status === 'idle') return <FeedSkeleton count={3} />;
  if (list.status === 'error') {
    return (
      <FeedPanel>
        <ExploreError onRetry={list.retry} />
      </FeedPanel>
    );
  }
  if (list.items.length === 0) return <FeedEmpty tab={tab} />;

  const peopleAt = tab === 'following' ? Math.min(PEOPLE_CARD_AFTER, list.items.length) : -1;

  return (
    <div>
      <ul className="space-y-2" aria-label={t('label')} aria-busy={list.loadingMore || undefined} data-testid="home-feed-list">
        {list.items.map((item, index) => (
          <Fragment key={item.id}>
            <li>
              <FeedItemCard item={item} timeZone={timeZone} />
            </li>
            {index + 1 === peopleAt && (
              <li data-testid="feed-people-card">
                <PeopleSection />
              </li>
            )}
          </Fragment>
        ))}
      </ul>

      {list.loadMoreError ? (
        <div role="alert" className="mt-6 flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-destructive">{lists('loadMoreError')}</p>
          <Button variant="outline" onClick={list.retry}>
            <RotateCw aria-hidden="true" />
            {common('retry')}
          </Button>
        </div>
      ) : (
        list.hasMore && (
          <>
            <div ref={sentinelRef} aria-hidden="true" className="h-px" data-testid="feed-sentinel" />
            <LoadMoreButton onClick={list.loadMore} loading={list.loadingMore} label={lists('loadMore')} loadingLabel={lists('loadingMore')} />
          </>
        )
      )}
    </div>
  );
}

type EmptyKind = FeedTab | 'nearbyNoTown';

/** Nothing (yet) in a tab: a title, one line and the action that fills it. */
function FeedEmpty({ tab }: { tab: EmptyKind }) {
  const t = useTranslations('feed.empty');
  const locale = useLocale();

  const actions: Record<EmptyKind, ReactNode> = {
    following: (
      <Link href={exploreTabPath(locale, 'people')} className={buttonClass('sun')}>
        <UserRoundSearch aria-hidden="true" />
        {t('following.cta')}
      </Link>
    ),
    nearby: (
      <Link href={newMeetupPath(locale)} className={buttonClass('sun')}>
        <CalendarPlus aria-hidden="true" />
        {t('nearby.cta')}
      </Link>
    ),
    nearbyNoTown: (
      <Link href={`/${locale}/private/settings/profile`} className={buttonClass('sun')}>
        <MapPin aria-hidden="true" />
        {t('nearbyNoTown.cta')}
      </Link>
    ),
    mine: (
      <>
        <Link href={newMeetupPath(locale)} className={buttonClass('sun')}>
          <CalendarPlus aria-hidden="true" />
          {t('mine.create')}
        </Link>
        <Link href={exploreTabPath(locale, 'meetups')} className={buttonClass('outline')}>
          <Compass aria-hidden="true" />
          {t('mine.explore')}
        </Link>
      </>
    ),
  };

  return (
    <FeedPanel>
      <div className="flex flex-col items-start gap-3 py-2" data-testid={`feed-empty-${tab}`}>
        <h2 className="text-base font-bold">{t(`${tab}.title`)}</h2>
        <p className="text-sm text-muted-foreground">{t(`${tab}.body`)}</p>
        <div className="flex flex-wrap gap-2">{actions[tab]}</div>
      </div>
    </FeedPanel>
  );
}
