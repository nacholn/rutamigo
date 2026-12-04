'use client';

import type { ReactNode } from 'react';
import { Bike, Footprints, Mountain, MountainSnow, type LucideIcon } from 'lucide-react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import type { FeedMeetup, FeedPerson, FeedViewerStatus, MeetupSummary, SportSlug } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { AvatarStack } from '@/components/people/AvatarStack';
import { useDisplayName } from '@/hooks/useDisplayName';
import { meetupPaceRange } from '@/lib/meetups';
import { SPORT_AVATAR_TINT } from '@/lib/social';

/**
 * Shared pieces of the feed and activity cards (docs/guides/UI_PATTERNS.md, "Tarjeta de
 * actividad"): the card shell, sport glyph, stats row, relative time and the "friends going" line.
 */

/** A meetup as the cards take it: any MeetupSummary, plus the feed's social bits when present. */
export type FeedCardMeetup = MeetupSummary &
  Partial<Pick<FeedMeetup, 'route' | 'stravaUrl' | 'goingCount' | 'capacity' | 'viewerStatus' | 'friendsGoing' | 'friendsGoingCount'>>;

export const SPORT_ICON: Record<SportSlug, LucideIcon> = {
  running: Footprints,
  trail: Mountain,
  trekking: MountainSnow,
  cycling: Bike,
};

/** The sport's colour strip under a card without photo (literal classes, so Tailwind sees them). */
export const SPORT_STRIP: Record<SportSlug, string> = {
  running: 'bg-sport-running',
  trail: 'bg-sport-trail',
  trekking: 'bg-sport-trekking',
  cycling: 'bg-sport-cycling',
};

/** Round sport icon on the sport's soft tint (activity cards, Strava's activity-type icon). */
export function SportGlyph({ sport, className }: { sport: SportSlug; className?: string }) {
  const Icon = SPORT_ICON[sport];
  return (
    <span
      aria-hidden="true"
      data-sport={sport}
      className={cn('flex size-10 shrink-0 items-center justify-center rounded-full [&_svg]:size-5', SPORT_AVATAR_TINT[sport], className)}
    >
      <Icon />
    </span>
  );
}

/** One feed card: full-bleed panel on mobile, flat bordered card from sm up. */
export function FeedCard({
  labelledBy,
  testId,
  highlighted = false,
  className,
  children,
}: {
  labelledBy: string;
  testId: string;
  highlighted?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <article
      aria-labelledby={labelledBy}
      data-testid={testId}
      className={cn(
        '-mx-4 overflow-hidden border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x',
        highlighted && 'border-l-4 border-l-primary sm:border-l-4',
        className
      )}
    >
      {children}
    </article>
  );
}

/** "hace 2 h" from an ISO instant, refreshed every minute. */
export function useRelativeTime(): (iso: string) => string {
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  return (iso: string) => format.relativeTime(new Date(iso), now);
}

/** One stat of the activity row: big value over a small label (Strava). */
export interface FeedStat {
  key: 'distance' | 'elevation' | 'duration' | 'pace' | 'speed';
  value: string;
}

/**
 * The stats a card shows, in Strava order: distance · elevation · pace (or speed), or with
 * `duration` distance · elevation · time (activity cards). Only what is set.
 */
export function useFeedStats(
  meetup: Pick<MeetupSummary, 'sport' | 'paceMinSecPerKm' | 'paceMaxSecPerKm' | 'distanceKm' | 'elevationGainM' | 'estimatedMinutes'>,
  { duration = false }: { duration?: boolean } = {}
): FeedStat[] {
  const card = useTranslations('meetups.card');
  const progress = useTranslations('profile.progress');
  const locale = useLocale();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const pace = duration ? null : meetupPaceRange(meetup.sport, meetup.paceMinSecPerKm, meetup.paceMaxSecPerKm, locale);
  const minutes = meetup.estimatedMinutes;
  const stats: (FeedStat | null)[] = [
    meetup.distanceKm !== null ? { key: 'distance', value: card('distance', { km: number(meetup.distanceKm) }) } : null,
    meetup.elevationGainM !== null && meetup.elevationGainM > 0
      ? { key: 'elevation', value: card('elevation', { m: number(meetup.elevationGainM) }) }
      : null,
    duration && minutes !== null && minutes > 0
      ? {
          key: 'duration',
          value:
            minutes >= 60
              ? progress('hours', { h: Math.floor(minutes / 60), m: minutes % 60 })
              : progress('minutes', { m: minutes }),
        }
      : null,
    pace ? { key: pace.kind, value: card(pace.kind, { value: pace.value }) } : null,
  ];
  return stats.filter((s): s is FeedStat => s !== null);
}

/** The stats row of a card (`dl`, big numbers). Nothing when there are no stats. */
export function FeedStats({ stats, className }: { stats: readonly FeedStat[]; className?: string }) {
  const t = useTranslations('feed.stats');
  if (stats.length === 0) return null;
  return (
    <dl className={cn('flex gap-x-5 overflow-x-auto', className)} data-testid="feed-stats">
      {stats.map((stat) => (
        <div key={stat.key} className="min-w-0 shrink-0">
          <dt className="text-xs text-muted-foreground">{t(stat.key)}</dt>
          <dd className="text-xl font-bold leading-tight text-card-foreground tabular">{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** going · waitlist · none: the feed's own field, or derived from a plain MeetupSummary. */
export function meetupViewerStatus(meetup: FeedCardMeetup): FeedViewerStatus {
  if (meetup.viewerStatus) return meetup.viewerStatus;
  if (meetup.myStatus === 'signed_up' || meetup.isOrganizer) return 'going';
  if (meetup.myStatus === 'waitlisted') return 'waitlist';
  return 'none';
}

/**
 * Which names the "friends going" line shows: all of them up to three, otherwise the first two
 * and "N more" (Strava: "Ana, Luis and 3 more friends").
 */
export function friendsLine(friends: readonly FeedPerson[], total: number): { names: string[]; more: number } {
  const count = Math.max(total, friends.length);
  if (count <= 3) return { names: friends.slice(0, count).map((f) => f.name), more: 0 };
  return { names: friends.slice(0, 2).map((f) => f.name), more: count - Math.min(2, friends.length) };
}

/** "Ana, Luis y 3 amigos más van" with the stacked faces. Nothing without friends going. */
export function FriendsGoing({ friends, total }: { friends: readonly FeedPerson[]; total: number }) {
  const t = useTranslations('feed.friends');
  const nameOf = useDisplayName();
  if (friends.length === 0 || total <= 0) return null;
  const { names, more } = friendsLine(friends, total);
  const [a = '', b = '', c = ''] = names.map(nameOf);
  const text =
    more > 0
      ? names.length === 1
        ? t('oneMore', { a, count: more })
        : t('more', { a, b, count: more })
      : names.length === 1
        ? t('one', { a })
        : names.length === 2
          ? t('two', { a, b })
          : t('three', { a, b, c });
  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground" data-testid="friends-going">
      <AvatarStack people={friends} />
      <span className="min-w-0 truncate">{text}</span>
    </p>
  );
}
