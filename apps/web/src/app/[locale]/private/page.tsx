'use client';

import Link from 'next/link';
import { Contact, MapPin, Pencil, Search, UserRoundSearch, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatPace } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';
import { MyNextMeetups } from '@/components/meetups/MyNextMeetups';
import { buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { firstName } from '@/lib/utils';

/** Private home. Groups and meetups arrive in phases 2 and 3. */
export default function PrivateHomePage() {
  const t = useTranslations('private.home');
  const profileT = useTranslations('profile');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const socialT = useTranslations('social.explore');
  const locale = useLocale();
  const { profile } = useAuth();
  const { badges } = useShellBadges();
  if (!profile) return null; // PrivateShell only renders us with a profile

  const town = profile.municipality?.name ?? '';

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-[2rem] bg-ink px-6 py-10 text-paper shadow-raised sm:px-10">
        <div className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-gradient-route opacity-50 blur-3xl" aria-hidden="true" />
        <div className="relative">
          <h1 className="text-3xl font-black sm:text-5xl">{t('greeting', { name: firstName(profile.name) })}</h1>
          <p className="mt-3 flex items-center gap-2 text-paper/80">
            <MapPin className="size-5 text-sun" aria-hidden="true" />
            {t('subtitle', { town })}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold">{t('yourSports')}</h2>
          <Link
            href={`/${locale}/private/profile`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
          >
            <Pencil className="size-4" aria-hidden="true" />
            {t('editProfile')}
          </Link>
        </div>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {profile.sports.map((s) => (
            <li key={s.sport} className="space-y-2 rounded-xl bg-muted p-4">
              <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
              <p className="font-bold">{levelsT(s.level)}</p>
              {s.paceSecPerKm !== null && (
                <p className="text-sm text-muted-foreground tabular">
                  {profileT('sports.paceValue', { pace: formatPace(s.paceSecPerKm) })}
                </p>
              )}
              {s.disciplines.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  {s.disciplines.map((d) => sportsT(`disciplines.${s.sport}.${d}`)).join(' · ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="explore-people"
        className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 shadow-card sm:flex-row sm:items-center"
      >
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary" aria-hidden="true">
          <UserRoundSearch className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="explore-people" className="text-xl font-extrabold">
            {socialT('peopleTitle')}
          </h2>
          <p className="mt-1 text-muted-foreground">{socialT('peopleText')}</p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <Link href={`/${locale}/private/people`} className={buttonClass('sun')}>
            <Search aria-hidden="true" />
            {socialT('peopleCta')}
          </Link>
          <Link
            href={`/${locale}/private/contacts`}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
          >
            <Contact className="size-4" aria-hidden="true" />
            {socialT('contactsCta')}
            <NavBadge count={badges.friendRequests} />
            <NavBadgeLabel count={badges.friendRequests} />
          </Link>
        </div>
      </section>

      <MyNextMeetups />

      <section className="grid gap-4 sm:grid-cols-2">
        {[{ icon: UsersRound, title: t('groupsTitle'), text: t('groupsText') }].map(({ icon: Icon, title, text }) => (
          <article key={title} className="rounded-2xl border border-dashed border-input p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-secondary-soft text-secondary">
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <span className="rounded-full bg-sun px-3 py-1 text-xs font-bold uppercase tracking-wide text-ink">
                {t('soon')}
              </span>
            </div>
            <h2 className="mt-4 text-lg font-extrabold">{title}</h2>
            <p className="mt-1 text-muted-foreground">{text}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
