'use client';

import Link from 'next/link';
import { CalendarDays, ChevronRight, MapPin, Pencil, Route, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { Profile } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { UserAvatar } from '@/components/people/UserAvatar';
import { firstName } from '@/lib/utils';

/**
 * Home, left rail (Strava's athlete card): avatar, greeting (the page's h1), town, my sports
 * with level and quick links. On mobile it is the compact header row above the feed.
 */
export function ProfileSummary({
  profile,
}: {
  profile: Pick<Profile, 'name' | 'municipality' | 'sports' | 'avatarPathBase'>;
}) {
  const t = useTranslations('private.home');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const town = profile.municipality?.name ?? null;
  const links = [
    { href: `/${locale}/private/meetups?tab=going`, label: t('links.meetups'), icon: CalendarDays },
    { href: `/${locale}/private/groups`, label: t('links.groups'), icon: UsersRound },
    { href: `/${locale}/private/routes`, label: t('links.routes'), icon: Route },
  ];

  return (
    <section
      aria-labelledby="home-greeting"
      className="-mx-4 border-b border-border bg-card px-4 py-3 sm:mx-0 sm:rounded-lg sm:border lg:p-0"
    >
      <div className="flex items-center gap-3 lg:flex-col lg:items-center lg:px-4 lg:pb-3 lg:pt-5 lg:text-center">
        <UserAvatar
          name={profile.name}
          sport={profile.sports[0]?.sport ?? null}
          pathBase={profile.avatarPathBase}
          className="size-12 text-base lg:size-16 lg:text-xl"
        />
        <div className="min-w-0 flex-1">
          <h1 id="home-greeting" className="truncate text-lg font-bold lg:text-xl">
            {t('greeting', { name: firstName(profile.name) })}
          </h1>
          <p className="flex items-center gap-1 text-sm text-muted-foreground lg:justify-center">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{town ? t('subtitle', { town }) : t('subtitleNoTown')}</span>
          </p>
        </div>
        <Link
          href={`/${locale}/private/profile`}
          aria-label={t('editProfile')}
          title={t('editProfile')}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
        >
          <Pencil className="size-4" aria-hidden="true" />
        </Link>
      </div>

      {profile.sports.length > 0 && (
        <ul
          className="mt-2 flex flex-wrap gap-1.5 lg:mt-0 lg:justify-center lg:border-t lg:border-border lg:px-4 lg:py-3"
          aria-label={t('yourSports')}
        >
          {profile.sports.map((s) => (
            <li key={s.sport}>
              <SportBadge sport={s.sport}>
                {sportsT(`${s.sport}.name`)} · {levelsT(s.level)}
              </SportBadge>
            </li>
          ))}
        </ul>
      )}

      <nav aria-label={t('links.label')} className="hidden border-t border-border py-1 lg:block">
        <ul>
          {links.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex min-h-11 items-center gap-3 px-4 text-sm font-semibold hover:bg-muted"
              >
                <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
          <li>
            <Link
              href={`/${locale}/private/profile`}
              className="flex min-h-11 items-center gap-3 px-4 text-sm font-semibold hover:bg-muted"
            >
              <Pencil className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="flex-1">{t('editProfile')}</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        </ul>
      </nav>
    </section>
  );
}
