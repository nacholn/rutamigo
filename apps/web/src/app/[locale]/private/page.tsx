'use client';

import { MyNextMeetups } from '@/components/meetups/MyNextMeetups';
import { useAuth } from '@/contexts/AuthContext';
import { GroupsForYou } from './_explore/GroupsForYou';
import { MeetupsForYou } from './_explore/MeetupsForYou';
import { NewsTeaser } from './_explore/NewsTeaser';
import { PeopleSection } from './_explore/PeopleSection';
import { ProfileSummary } from './_explore/ProfileSummary';
import { RankingTeaser } from './_explore/RankingTeaser';
import { RoutesNearby } from './_explore/RoutesNearby';
import { UnreadNotifications } from './_explore/UnreadNotifications';

/**
 * Private home (docs/features/FEATURE_HOME.md), laid out like Strava's dashboard: on desktop
 * three columns (my profile card · the feed · discovery rail), on mobile one column with a
 * compact profile row, the feed and then the rail blocks. The feed is My next meetups +
 * Meetups for you as activity cards; the rail has Unread notifications, Groups for you,
 * Routes near me, People, Rankings and Novedades (latest news; hidden when there are none). Each block loads on its own with skeleton, empty and
 * error (retry) states.
 */
export default function PrivateHomePage() {
  const { profile } = useAuth();
  if (!profile) return null; // PrivateShell only renders us with a profile

  return (
    <div className="mx-auto max-w-2xl lg:grid lg:max-w-none lg:grid-cols-[15rem_minmax(0,1fr)_19rem] lg:items-start lg:gap-4 xl:grid-cols-[16rem_minmax(0,1fr)_21rem]">
      <aside className="lg:sticky lg:top-[calc(var(--ra-sticky-top)+1rem)]">
        <ProfileSummary profile={profile} />
      </aside>

      <div className="mt-3 space-y-5 lg:mt-0" data-testid="home-feed">
        <MyNextMeetups />
        <MeetupsForYou profile={profile} />
      </div>

      <div className="mt-5 space-y-3 lg:mt-0" data-testid="home-rail">
        <UnreadNotifications />
        <GroupsForYou profile={profile} />
        <RoutesNearby profile={profile} />
        <PeopleSection />
        <RankingTeaser />
        <NewsTeaser />
      </div>
    </div>
  );
}
