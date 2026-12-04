'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronRight, Compass, Lock, Route as RouteIcon, RotateCw, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { FeedItem, FeedPhoto, GroupSummary, MeetupSummary, RouteSummary, UserOverview } from '@rutamigo/config';
import { ActivityCard } from '@/components/feed/ActivityCard';
import { FeedSkeleton } from '@/components/feed/FeedList';
import type { FeedCardMeetup } from '@/components/feed/FeedParts';
import { GroupCard } from '@/components/groups/GroupCard';
import { MeetupCard } from '@/components/meetups/MeetupCard';
import { RouteList } from '@/components/routes/RouteList';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton, LoadMoreButton } from '@/components/ui/ListGrid';
import { Button, buttonClass } from '@/components/ui/form';
import { useInView } from '@/hooks/useInView';
import { usePagedList } from '@/hooks/usePagedList';
import { exploreTabPath } from '@/lib/explore';
import { privateGroupPath } from '@/lib/groups';
import { browserTimeZone, privateMeetupPath } from '@/lib/meetups';
import { newRoutePath, privateRoutePath } from '@/lib/routes';

/** A titled block of the profile (full-bleed panel on mobile). */
export function ProfileSection({
  id,
  title,
  action,
  children,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="font-heading text-lg font-bold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Summary → upcoming meetups (from the overview's activity), with "See all" on your own. */
export function UpcomingMeetups({ meetups, self }: { meetups: readonly MeetupSummary[]; self: boolean }) {
  const t = useTranslations('profile.page');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  return (
    <ProfileSection
      id="profile-upcoming"
      title={t('upcoming.title')}
      action={
        self ? (
          <Link
            href={`/${locale}/private/meetups`}
            className="-mr-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary hover:bg-primary-soft"
          >
            {t('upcoming.seeAll')}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null
      }
    >
      {meetups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{self ? t('upcoming.emptySelf') : t('upcoming.emptyOther')}</p>
      ) : (
        <ListGrid label={t('upcoming.title')}>
          {meetups.map((m) => (
            <MeetupCard key={m.id} meetup={m} href={privateMeetupPath(locale, m.id)} timeZone={timeZone} />
          ))}
        </ListGrid>
      )}
    </ProfileSection>
  );
}

/** Lock card: their profile or activity is only for friends. */
export function PrivateNotice({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card px-6 py-8 text-center" data-testid="profile-private">
      <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">
        <Lock className="size-7" />
      </div>
      <h2 className="text-lg font-bold">{title}</h2>
      {body && <p className="mx-auto mt-2 max-w-md text-muted-foreground">{body}</p>}
      {children && <div className="mx-auto mt-5 max-w-sm">{children}</div>}
    </div>
  );
}

/** Activity of someone else: their latest attended meetups (overview), or a lock when private. */
export function OtherActivity({ overview, name }: { overview: UserOverview; name: string }) {
  const t = useTranslations('profile.page');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  if (!overview.activity) return <PrivateNotice title={t('activityPrivate', { name })} />;
  const recent = overview.activity.recent;
  if (recent.length === 0) {
    return <ListEmptyState icon={<CalendarDays />} title={t('activity.emptyOther', { name })} headingLevel={2} />;
  }
  return (
    <ul className="space-y-2" aria-label={t('tabs.activity')}>
      {recent.map((m) => (
        <li key={m.id}>
          <ActivityCard meetup={m} href={privateMeetupPath(locale, m.id)} timeZone={timeZone} />
        </li>
      ))}
    </ul>
  );
}

interface ActivityEntry {
  meetup: FeedCardMeetup;
  photos: FeedPhoto[];
  photoCount: number;
}

/**
 * Past meetups of a feed page as activities: finished `meetup` items and `photos` items, one
 * entry per meetup (the photos join their meetup), in feed order.
 */
export function activityEntries(items: readonly FeedItem[]): ActivityEntry[] {
  const byId = new Map<string, ActivityEntry>();
  for (const item of items) {
    if (item.type === 'meetup' && item.meetup.status === 'finished') {
      const entry = byId.get(item.meetup.id);
      if (entry) entry.meetup = item.meetup;
      else byId.set(item.meetup.id, { meetup: item.meetup, photos: [], photoCount: 0 });
    } else if (item.type === 'photos') {
      const entry = byId.get(item.meetup.id);
      if (entry) {
        entry.photos = item.photos;
        entry.photoCount = item.photoCount;
      } else {
        byId.set(item.meetup.id, { meetup: item.meetup, photos: item.photos, photoCount: item.photoCount });
      }
    }
  }
  return [...byId.values()];
}

const MINE = { tab: 'mine' };

/** Your own activity: the past meetups of the feed's "My meetups" (with photos and links), paged. */
export function SelfActivity() {
  const t = useTranslations('profile.page');
  const lists = useTranslations('lists');
  const common = useTranslations('common');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const list = usePagedList<FeedItem>('/api/private/feed', MINE);
  const entries = useMemo(() => activityEntries(list.items), [list.items]);
  const [sentinelRef, inView] = useInView({ rootMargin: '0px 0px 400px 0px' });
  const canLoad = list.hasMore && !list.loadingMore && !list.loadMoreError;
  const { loadMore } = list;

  useEffect(() => {
    if (inView && canLoad) loadMore();
  }, [inView, canLoad, loadMore]);

  if (list.status === 'loading' || list.status === 'idle') return <FeedSkeleton count={2} />;
  if (list.status === 'error') return <ListErrorState onRetry={list.retry} />;
  if (entries.length === 0 && !list.hasMore) {
    return (
      <ListEmptyState
        icon={<CalendarDays />}
        title={t('activity.emptySelf')}
        action={
          <Link href={exploreTabPath(locale, 'meetups')} className={buttonClass('sun')}>
            <Compass aria-hidden="true" />
            {t('activity.find')}
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <ul className="space-y-2" aria-label={t('tabs.activity')}>
        {entries.map((entry) => (
          <li key={entry.meetup.id}>
            <ActivityCard
              meetup={entry.meetup}
              href={privateMeetupPath(locale, entry.meetup.id)}
              timeZone={timeZone}
              photos={entry.photos}
              photoCount={entry.photoCount}
            />
          </li>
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
            <div ref={sentinelRef} aria-hidden="true" className="h-px" />
            <LoadMoreButton onClick={list.loadMore} loading={list.loadingMore} label={lists('loadMore')} loadingLabel={lists('loadingMore')} />
          </>
        )
      )}
    </div>
  );
}

const MINE_ONLY = { mine: true };

/** Your groups (GET /api/private/groups?mine=true) as group cards. */
export function SelfGroups() {
  const t = useTranslations('profile.page');
  const locale = useLocale();
  const list = usePagedList<GroupSummary>('/api/private/groups', MINE_ONLY);

  if (list.status === 'loading' || list.status === 'idle') return <ListSkeleton count={3} />;
  if (list.status === 'error') return <ListErrorState onRetry={list.retry} />;
  if (list.items.length === 0) {
    return (
      <ListEmptyState
        icon={<UsersRound />}
        title={t('groups.empty')}
        action={
          <Link href={exploreTabPath(locale, 'groups')} className={buttonClass('sun')}>
            <Compass aria-hidden="true" />
            {t('groups.find')}
          </Link>
        }
      />
    );
  }
  return (
    <ListGrid
      label={t('tabs.groups')}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      onLoadMore={list.loadMore}
      loadMoreError={list.loadMoreError}
      onRetry={list.retry}
    >
      {list.items.map((group) => (
        <GroupCard key={group.id} group={group} href={privateGroupPath(locale, group.slug)} showRole />
      ))}
    </ListGrid>
  );
}

/** Your routes (GET /api/private/routes?mine=true) as route cards. */
export function SelfRoutes() {
  const t = useTranslations('profile.page');
  const locale = useLocale();
  const list = usePagedList<RouteSummary>('/api/private/routes', MINE_ONLY);
  return (
    <RouteList
      list={list}
      label={t('tabs.routes')}
      hrefOf={(route) => privateRoutePath(locale, route.slug)}
      empty={
        <ListEmptyState
          icon={<RouteIcon />}
          title={t('routes.empty')}
          action={
            <Link href={newRoutePath(locale)} className={buttonClass('sun')}>
              <RouteIcon aria-hidden="true" />
              {t('routes.create')}
            </Link>
          }
        />
      }
    />
  );
}
