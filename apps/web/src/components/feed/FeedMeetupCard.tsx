'use client';

import Link from 'next/link';
import { ChevronRight, MapPin, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { SportBadge, cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { ExternalLinks } from '@/components/meetups/ExternalLinks';
import { MeetupStatusBadge, MyStatusChip, RecurringChip } from '@/components/meetups/MeetupBadges';
import { buttonClass } from '@/components/ui/form';
import { dayKeyOf, formatMeetupShort, formatMeetupTime, relativeDay } from '@/lib/meetups';
import { SPORT_AVATAR_TINT } from '@/lib/social';
import { initials } from '@/lib/utils';
import {
  FeedCard,
  FeedStats,
  FriendsGoing,
  SPORT_STRIP,
  meetupViewerStatus,
  useFeedStats,
  useRelativeTime,
  type FeedCardMeetup,
} from './FeedParts';

export { useFeedStats, type FeedStat } from './FeedParts';

/**
 * A meetup as an activity in the home feed (Strava, but social): who organises it (group or
 * "personal meetup") and how long ago it moved, the title, sport · level · when · where, a stats
 * row with big numbers, Strava / Wikiloc chips, the photo (or the sport's colour strip) and a
 * footer with the friends going, seats and the way in ("I'm in" → the meetup detail, where the
 * join flow with its confirmations lives; MyStatusChip "Going" / "Waitlist" when signed up).
 * Takes a FeedMeetup or any MeetupSummary (the social bits are then left out).
 */
export function FeedMeetupCard({
  meetup,
  href,
  timeZone,
  ts,
}: {
  meetup: FeedCardMeetup;
  href: string;
  timeZone: string;
  /** The feed item's instant: shown as "2 h ago" in the header. */
  ts?: string;
}) {
  const t = useTranslations('feed.meetup');
  const card = useTranslations('meetups.card');
  const dayT = useTranslations('meetups.dayHeader');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const ago = useRelativeTime();
  const stats = useFeedStats(meetup);
  const cancelled = meetup.status === 'cancelled';
  const past = meetup.status === 'finished';
  const status = meetupViewerStatus(meetup);
  const going = status === 'going' && !cancelled;
  const who = meetup.group?.name ?? t('personal');
  const relative = relativeDay(dayKeyOf(meetup.startsAt, timeZone), timeZone);
  const when =
    relative === 'today' || relative === 'tomorrow'
      ? `${dayT(relative)} · ${formatMeetupTime(meetup.startsAt, locale, timeZone)}`
      : formatMeetupShort(meetup.startsAt, locale, timeZone);
  const titleId = `feed-meetup-${meetup.id}`;
  const goingCount = meetup.goingCount ?? meetup.counts.signedUp + meetup.counts.guests;
  const capacity = meetup.capacity !== undefined ? meetup.capacity : meetup.counts.capacity;

  return (
    <FeedCard labelledBy={titleId} testId="feed-meetup" highlighted={going} className={cn(cancelled && 'opacity-75')}>
      <header className="flex items-center gap-3 px-4 pb-1 pt-3">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold',
            SPORT_AVATAR_TINT[meetup.sport]
          )}
          aria-hidden="true"
        >
          {meetup.group ? initials(who) : <UsersRound className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-card-foreground">{who}</p>
          {ts && (
            <p className="text-xs text-muted-foreground">
              <time dateTime={ts}>{ago(ts)}</time>
            </p>
          )}
        </div>
        {!past && !cancelled && <MyStatusChip status={meetup.myStatus} organiser={meetup.isOrganizer} />}
      </header>

      <div className="px-4">
        <h3 id={titleId} className="mt-1 text-lg font-bold leading-snug text-card-foreground">
          <Link href={href} className="hover:underline">
            {meetup.title}
          </Link>
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <SportBadge sport={meetup.sport}>
            {meetup.discipline ? sportsT(`disciplines.${meetup.sport}.${meetup.discipline}`) : sportsT(`${meetup.sport}.name`)}
          </SportBadge>
          {meetup.level && (
            <span className="rounded-full bg-muted px-2 py-0.5 font-bold text-muted-foreground" data-testid="feed-level">
              {levelsT(meetup.level)}
            </span>
          )}
          <MeetupStatusBadge status={meetup.status} />
          <RecurringChip series={meetup.series} />
        </div>
        <p className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          <time dateTime={meetup.startsAt} className={cn('shrink-0 font-semibold text-foreground tabular', cancelled && 'line-through')}>
            {when}
          </time>
          <span aria-hidden="true">·</span>
          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{meetup.municipality.name}</span>
          {meetup.distanceFromKm !== null && (
            <span className="shrink-0 tabular">({card('away', { km: Math.round(meetup.distanceFromKm) })})</span>
          )}
        </p>

        <FeedStats stats={stats} className="mt-3 pb-1" />
        <ExternalLinks
          className="mt-2 pb-2"
          links={[
            { field: 'route', url: meetup.route?.url },
            { field: 'strava', url: meetup.stravaUrl },
          ]}
        />
      </div>

      {meetup.mainImagePathBase ? (
        <Link href={href} tabIndex={-1} aria-hidden="true" className="mt-2 block">
          <ResponsiveImage
            pathBase={meetup.mainImagePathBase}
            alt=""
            size="medium"
            sizes="(min-width: 640px) 576px, 100vw"
            className="aspect-[2/1] w-full object-cover"
          />
        </Link>
      ) : (
        <div className={cn('mt-2 h-1', SPORT_STRIP[meetup.sport])} aria-hidden="true" data-testid="feed-sport-strip" />
      )}

      <div className="space-y-2 px-4 pb-2 pt-2.5">
        <FriendsGoing friends={meetup.friendsGoing ?? []} total={meetup.friendsGoingCount ?? 0} />
        <footer className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground tabular" data-testid="feed-capacity">
            <UsersRound className="size-4" aria-hidden="true" />
            {capacity !== null ? (
              <span aria-label={t('seatsLabel', { going: goingCount, capacity })}>
                {t('capacity', { going: goingCount, capacity })}
              </span>
            ) : (
              <span>{t('goingCount', { count: goingCount })}</span>
            )}
          </p>
          {status === 'none' && !past && !cancelled ? (
            <Link href={href} className={buttonClass('sun', 'h-11 px-4 text-sm')}>
              {t('join')}
            </Link>
          ) : (
            <Link
              href={href}
              className="-mr-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary hover:bg-primary-soft"
            >
              {t('open')}
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          )}
        </footer>
      </div>
    </FeedCard>
  );
}
