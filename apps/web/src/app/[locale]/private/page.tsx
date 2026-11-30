'use client';

import Link from 'next/link';
import { MapPin, Pencil } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { SportBadge } from '@rutamigo/ui';
import { MyNextMeetups } from '@/components/meetups/MyNextMeetups';
import { useAuth } from '@/contexts/AuthContext';
import { firstName } from '@/lib/utils';
import { GroupsForYou } from './_explore/GroupsForYou';
import { MeetupsForYou } from './_explore/MeetupsForYou';
import { PeopleSection } from './_explore/PeopleSection';
import { RankingTeaser } from './_explore/RankingTeaser';
import { RoutesNearby } from './_explore/RoutesNearby';
import { UnreadNotifications } from './_explore/UnreadNotifications';

/**
 * Private home, Explore (docs/features/FEATURE_HOME.md): greeting with my town and sports, then
 * My next meetups · Meetups for you (my groups, else near me) · Groups for you · Routes near me · People · Rankings · Unread notifications. Each
 * section loads on its own with skeleton, empty and error (retry) states.
 */
export default function PrivateHomePage() {
  const t = useTranslations('private.home');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const { profile } = useAuth();
  if (!profile) return null; // PrivateShell only renders us with a profile

  const town = profile.municipality?.name ?? null;

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="relative overflow-hidden rounded-[2rem] bg-ink px-6 py-8 text-paper shadow-raised sm:px-10 sm:py-10">
        <div
          className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-gradient-route opacity-50 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative">
          <h1 className="text-3xl font-black sm:text-5xl">{t('greeting', { name: firstName(profile.name) })}</h1>
          <p className="mt-3 flex items-center gap-2 text-paper/80">
            <MapPin className="size-5 shrink-0 text-sun" aria-hidden="true" />
            {town ? t('subtitle', { town }) : t('subtitleNoTown')}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {profile.sports.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label={t('yourSports')}>
                {profile.sports.map((s) => (
                  <li key={s.sport}>
                    <SportBadge sport={s.sport} variant="solid">
                      {sportsT(`${s.sport}.name`)} · {levelsT(s.level)}
                    </SportBadge>
                  </li>
                ))}
              </ul>
            )}
            <Link
              href={`/${locale}/private/profile`}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-sun hover:bg-paper/10"
            >
              <Pencil className="size-4" aria-hidden="true" />
              {t('editProfile')}
            </Link>
          </div>
        </div>
      </section>

      <MyNextMeetups />
      <MeetupsForYou profile={profile} />
      <GroupsForYou profile={profile} />
      <RoutesNearby profile={profile} />
      <PeopleSection />
      <RankingTeaser />
      <UnreadNotifications />
    </div>
  );
}
