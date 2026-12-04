'use client';

import { useSearchParams } from 'next/navigation';
import { CalendarDays, Route as RouteIcon, UserRound, UsersRound, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Tabs } from '@/components/ui/Tabs';
import { EXPLORE_TABS, exploreTabPath, readExploreTab, type ExploreTab } from '@/lib/explore';
import { GroupsDiscover } from '../groups/GroupsView';
import { MeetupsList } from '../meetups/MeetupsView';
import { PeopleSearch } from '../people/PeopleView';
import { RoutesBrowser } from '../routes/RoutesView';

const ICONS: Record<ExploreTab, LucideIcon> = {
  meetups: CalendarDays,
  routes: RouteIcon,
  groups: UsersRound,
  people: UserRound,
};

/**
 * Discovery, Strava/Wikiloc style (docs/features/FEATURE_APP_SHELL.md, "Explore"): Meetups ·
 * Routes · Groups · People as underline tabs (`?tab=`). Each body is the same component the
 * section page uses (upcoming meetups, route search, group discovery, people search), with its
 * filters in the URL.
 */
export function ExploreView() {
  const t = useTranslations('explore');
  const locale = useLocale();
  const searchParams = useSearchParams();
  const tab = readExploreTab(searchParams.get('tab'));

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>

      <Tabs
        className="mt-4"
        aria-label={t('tabsLabel')}
        active={tab}
        items={EXPLORE_TABS.map((id) => ({ id, label: t(`tabs.${id}`), icon: ICONS[id] }))}
        hrefFor={(id) => exploreTabPath(locale, id)}
      />

      <div className="mt-6" data-testid={`explore-${tab}`}>
        {tab === 'meetups' && <MeetupsList tab="upcoming" />}
        {tab === 'routes' && <RoutesBrowser tab="explore" />}
        {tab === 'groups' && <GroupsDiscover />}
        {tab === 'people' && <PeopleSearch />}
      </div>
    </div>
  );
}
