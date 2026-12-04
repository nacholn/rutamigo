'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Bell, ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { FEED_TABS, type Profile } from '@rutamigo/config';
import { FeedSkeleton } from '@/components/feed/FeedList';
import { UserAvatar } from '@/components/people/UserAvatar';
import { Tabs } from '@/components/ui/Tabs';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { DESKTOP_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { feedTabHref, readFeedTab } from '@/lib/feed';
import { firstName } from '@/lib/utils';
import { GroupsForYou } from './_explore/GroupsForYou';
import { HomeFeed } from './_explore/HomeFeed';
import { NewsTeaser } from './_explore/NewsTeaser';
import { RankingTeaser } from './_explore/RankingTeaser';
import { RoutesNearby } from './_explore/RoutesNearby';

/**
 * Private home, the Home ("Inicio") tab (docs/features/FEATURE_HOME.md): a social feed, Strava
 * style. A compact greeting row, a slim "unread notifications" banner, underline tabs
 * Following · Nearby · My meetups (`?tab=`) and the infinite feed. From `lg` a discovery rail
 * (groups for you, routes near me, ranking, news) sits on the right; on mobile it is left out so
 * nothing hides under an endless list.
 */
export default function PrivateHomePage() {
  return (
    <Suspense fallback={<FeedSkeleton count={3} />}>
      <PrivateHome />
    </Suspense>
  );
}

function PrivateHome() {
  const { profile } = useAuth();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  if (!profile) return null; // PrivateShell only renders us with a profile

  return (
    <div className="mx-auto max-w-2xl lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start lg:gap-6">
      <div className="min-w-0">
        <Greeting profile={profile} />
        <UnreadBanner />
        <FeedTabs profile={profile} />
      </div>
      {desktop && (
        <aside className="space-y-3 lg:sticky lg:top-[calc(var(--ra-sticky-top)+1rem)]" data-testid="home-rail">
          <GroupsForYou profile={profile} />
          <RoutesNearby profile={profile} />
          <RankingTeaser />
          <NewsTeaser />
        </aside>
      )}
    </div>
  );
}

/** Small avatar + "Hola, Ana" (the page's h1), not a big card. */
function Greeting({ profile }: { profile: Profile }) {
  const t = useTranslations('private.home');
  const locale = useLocale();
  return (
    <div className="flex items-center gap-2.5">
      <Link href={`/${locale}/private/profile`} tabIndex={-1} aria-hidden="true" className="shrink-0">
        <UserAvatar
          name={profile.name}
          sport={profile.sports.find((s) => s.isPrimary)?.sport ?? profile.sports[0]?.sport ?? null}
          pathBase={profile.avatarPathBase}
          className="size-9 text-sm"
        />
      </Link>
      <h1 className="min-w-0 truncate font-heading text-lg font-bold">{t('greeting', { name: firstName(profile.name) })}</h1>
    </div>
  );
}

/** One line to the notifications when there are unread ones (the count of the shell badge). */
function UnreadBanner() {
  const t = useTranslations('private.home');
  const locale = useLocale();
  const { badges } = useShellBadges();
  if (badges.notifications <= 0) return null;
  return (
    <Link
      href={`/${locale}/private/notifications?filter=unread`}
      data-testid="home-unread-banner"
      className="press mt-3 flex min-h-11 items-center gap-2 rounded-lg bg-primary-soft px-3 text-sm font-bold text-foreground hover:bg-muted"
    >
      <Bell className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{t('unread', { count: badges.notifications })}</span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

function FeedTabs({ profile }: { profile: Profile }) {
  const t = useTranslations('feed');
  const locale = useLocale();
  const tab = readFeedTab(useSearchParams().get('tab'));
  return (
    <>
      <Tabs
        className="mb-3 mt-3"
        aria-label={t('tabsLabel')}
        active={tab}
        items={FEED_TABS.map((id) => ({ id, label: t(`tabs.${id}`) }))}
        hrefFor={(id) => feedTabHref(locale, id)}
      />
      <div data-testid={`home-feed-${tab}`}>
        <HomeFeed key={tab} tab={tab} profile={profile} />
      </div>
    </>
  );
}
