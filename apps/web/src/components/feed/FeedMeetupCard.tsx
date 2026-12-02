'use client';

import Link from 'next/link';
import { ChevronRight, MapPin } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import {
  CapacityMeter,
  MeetupStatusBadge,
  MyStatusChip,
  RecurringChip,
} from '@/components/meetups/MeetupBadges';
import {
  dayKeyOf,
  formatMeetupShort,
  formatMeetupTime,
  meetupPaceRange,
  relativeDay,
} from '@/lib/meetups';
import { SPORT_AVATAR_TINT } from '@/lib/social';
import { initials } from '@/lib/utils';

/** The sport's colour strip under a card without photo (literal classes, so Tailwind sees them). */
const SPORT_STRIP: Record<MeetupSummary['sport'], string> = {
  running: 'bg-sport-running',
  trail: 'bg-sport-trail',
  trekking: 'bg-sport-trekking',
  cycling: 'bg-sport-cycling',
};

/** One stat of the activity row: big value over a small label (Strava). */
export interface FeedStat {
  key: 'distance' | 'elevation' | 'pace' | 'speed' | 'level';
  value: string;
}

/**
 * The stats a meetup card shows, in Strava order: distance · elevation · pace (or speed) ·
 * level. Only what is set, at most four.
 */
export function useFeedStats(
  meetup: Pick<
    MeetupSummary,
    'sport' | 'level' | 'paceMinSecPerKm' | 'paceMaxSecPerKm' | 'distanceKm' | 'elevationGainM'
  >
): FeedStat[] {
  const card = useTranslations('meetups.card');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const number = (n: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const pace = meetupPaceRange(
    meetup.sport,
    meetup.paceMinSecPerKm,
    meetup.paceMaxSecPerKm,
    locale
  );
  const stats: (FeedStat | null)[] = [
    meetup.distanceKm !== null
      ? { key: 'distance', value: card('distance', { km: number(meetup.distanceKm) }) }
      : null,
    meetup.elevationGainM !== null && meetup.elevationGainM > 0
      ? { key: 'elevation', value: card('elevation', { m: number(meetup.elevationGainM) }) }
      : null,
    pace ? { key: pace.kind, value: card(pace.kind, { value: pace.value }) } : null,
    meetup.level ? { key: 'level', value: levelsT(meetup.level) } : null,
  ];
  return stats.filter((s): s is FeedStat => s !== null);
}

/**
 * A meetup as an activity in the home feed (Strava): who organises it and when, the title,
 * a stats row with big numbers, the photo (or the sport's colour strip) and a footer with
 * seats and the way in. Full-bleed on mobile, a flat bordered card from sm up.
 */
export function FeedMeetupCard({
  meetup,
  href,
  timeZone,
}: {
  meetup: MeetupSummary;
  href: string;
  timeZone: string;
}) {
  const t = useTranslations('private.home.feed');
  const card = useTranslations('meetups.card');
  const dayT = useTranslations('meetups.dayHeader');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const stats = useFeedStats(meetup);
  const cancelled = meetup.status === 'cancelled';
  const going = (meetup.myStatus === 'signed_up' || meetup.isOrganizer) && !cancelled;
  const who = meetup.group?.name ?? card('personal');
  const relative = relativeDay(dayKeyOf(meetup.startsAt, timeZone), timeZone);
  const when =
    relative === 'today' || relative === 'tomorrow'
      ? `${dayT(relative)} · ${formatMeetupTime(meetup.startsAt, locale, timeZone)}`
      : formatMeetupShort(meetup.startsAt, locale, timeZone);
  const titleId = `feed-meetup-${meetup.id}`;

  return (
    <article
      aria-labelledby={titleId}
      data-testid="feed-meetup"
      className={cn(
        '-mx-4 overflow-hidden border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x',
        going && 'border-l-4 border-l-primary sm:border-l-4',
        cancelled && 'opacity-75'
      )}
    >
      <header className="flex items-center gap-3 px-4 pb-1 pt-3">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold',
            SPORT_AVATAR_TINT[meetup.sport]
          )}
          aria-hidden="true"
        >
          {initials(who)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-card-foreground">{who}</p>
          <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <time
              dateTime={meetup.startsAt}
              className={cn('shrink-0 tabular', cancelled && 'line-through')}
            >
              {when}
            </time>
            <span aria-hidden="true">·</span>
            <MapPin className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{meetup.municipality.name}</span>
            {meetup.distanceFromKm !== null && (
              <span className="shrink-0 tabular">
                ({card('away', { km: Math.round(meetup.distanceFromKm) })})
              </span>
            )}
          </p>
        </div>
        <MyStatusChip status={meetup.myStatus} organiser={meetup.isOrganizer} />
      </header>

      <div className="px-4">
        <h3 id={titleId} className="mt-1 text-lg font-bold leading-snug text-card-foreground">
          <Link href={href} className="hover:underline">
            {meetup.title}
          </Link>
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <SportBadge sport={meetup.sport}>
            {meetup.discipline
              ? sportsT(`disciplines.${meetup.sport}.${meetup.discipline}`)
              : sportsT(`${meetup.sport}.name`)}
          </SportBadge>
          <MeetupStatusBadge status={meetup.status} />
          <RecurringChip series={meetup.series} />
        </div>

        {stats.length > 0 && (
          <dl className="mt-3 flex gap-x-5 overflow-x-auto pb-3" data-testid="feed-stats">
            {stats.map((stat) => (
              <div key={stat.key} className="min-w-0 shrink-0">
                <dt className="text-xs text-muted-foreground">{t(`stats.${stat.key}`)}</dt>
                <dd className="text-xl font-bold leading-tight text-card-foreground tabular">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {meetup.mainImagePathBase ? (
        <Link href={href} tabIndex={-1} aria-hidden="true" className="block">
          <ResponsiveImage
            pathBase={meetup.mainImagePathBase}
            alt=""
            size="medium"
            sizes="(min-width: 640px) 576px, 100vw"
            className="aspect-[2/1] w-full object-cover"
          />
        </Link>
      ) : (
        <div
          className={cn('h-1', SPORT_STRIP[meetup.sport])}
          aria-hidden="true"
          data-testid="feed-sport-strip"
        />
      )}

      <footer className="flex items-center justify-between gap-3 px-4 py-1.5">
        <CapacityMeter counts={meetup.counts} size="sm" />
        <Link
          href={href}
          className="-mr-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          {t('open')}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </footer>
    </article>
  );
}
