'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Lightbulb, Search, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { GroupSummary, Profile } from '@rutamigo/config';
import { ExploreEmpty, ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { GroupCard } from '@/components/groups/GroupCard';
import { ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { privateGroupPath } from '@/lib/groups';
import {
  EXPLORE_FETCH_SIZE,
  EXPLORE_SHOW,
  exploreNearParams,
  exploreSeeAllHref,
  profileSports,
  sharesSport,
} from '@/lib/home';
import { CompleteTownCta } from './CompleteTownCta';

/**
 * Explore: groups around my town that share one of my sports and that I am not in yet (active
 * members are left out; a pending request still shows, with its pill).
 */
export function GroupsForYou({ profile }: { profile: Pick<Profile, 'municipality' | 'sports'> }) {
  const t = useTranslations('private.home.groupsForYou');
  const locale = useLocale();
  const params = useMemo(() => exploreNearParams(profile), [profile]);
  const list = usePagedList<GroupSummary>('/api/private/groups', params, { pageSize: EXPLORE_FETCH_SIZE });
  const mine = useMemo(() => profileSports(profile), [profile]);
  const items = useMemo(
    () =>
      list.items
        .filter(
          (g) => g.membership?.status !== 'active' && sharesSport(g.sports.map((s) => s.sport), mine)
        )
        .slice(0, EXPLORE_SHOW),
    [list.items, mine]
  );

  return (
    <ExploreSection
      id="groups-for-you"
      icon={<UsersRound />}
      title={t('title')}
      seeAll={params ? { href: exploreSeeAllHref(locale, 'groups', profile), label: t('seeAll') } : null}
    >
      {!params ? (
        <CompleteTownCta />
      ) : list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={EXPLORE_SHOW} />
      ) : list.status === 'error' ? (
        <ExploreError onRetry={list.retry} />
      ) : items.length === 0 ? (
        <ExploreEmpty
          text={t('empty')}
          action={
            <div className="flex flex-wrap gap-2">
              <Link href={`/${locale}/private/groups?tab=discover`} className={buttonClass('sun')}>
                <Search aria-hidden="true" />
                {t('search')}
              </Link>
              <Link href={`/${locale}/private/groups/suggestions/new`} className={buttonClass('outline')}>
                <Lightbulb aria-hidden="true" />
                {t('suggest')}
              </Link>
            </div>
          }
        />
      ) : (
        <ListGrid label={t('title')}>
          {items.map((g) => (
            <GroupCard key={g.id} group={g} href={privateGroupPath(locale, g.slug)} />
          ))}
        </ListGrid>
      )}
    </ExploreSection>
  );
}
