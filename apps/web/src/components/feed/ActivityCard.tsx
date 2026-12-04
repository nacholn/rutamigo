'use client';

import Link from 'next/link';
import { MapPin, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { FeedPerson, FeedPhoto } from '@rutamigo/config';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { ExternalLinks } from '@/components/meetups/ExternalLinks';
import { AvatarStack } from '@/components/people/AvatarStack';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { useDisplayName } from '@/hooks/useDisplayName';
import { formatMeetupShort } from '@/lib/meetups';
import { FeedCard, FeedStats, SportGlyph, useFeedStats, useRelativeTime, type FeedCardMeetup } from './FeedParts';

/** Thumbnails in the photo strip of an activity card. */
export const ACTIVITY_PHOTOS_MAX = 4;

/**
 * A past meetup as a Strava activity (profile "Activity" tab and the feed's "attended" item):
 * sport icon, date and town, the title, distance · elevation · time, who went (faces + total),
 * a strip of photos when there are some, and Strava / Wikiloc chips. With `actor` the header is
 * "<friend> went to" (the feed); without it, the meetup's own group or "personal meetup".
 */
export function ActivityCard({
  meetup,
  href,
  timeZone,
  actor,
  ts,
  photos = [],
  photoCount,
}: {
  meetup: FeedCardMeetup;
  href: string;
  timeZone: string;
  actor?: FeedPerson;
  ts?: string;
  photos?: readonly FeedPhoto[];
  photoCount?: number;
}) {
  const t = useTranslations('feed');
  const locale = useLocale();
  const nameOf = useDisplayName();
  const ago = useRelativeTime();
  const stats = useFeedStats(meetup, { duration: true });
  const titleId = `activity-${actor ? `${actor.userId}-` : ''}${meetup.id}`;
  const people = meetup.goingCount ?? meetup.counts.signedUp + meetup.counts.guests;
  const shown = photos.slice(0, ACTIVITY_PHOTOS_MAX);
  const hiddenPhotos = Math.max(0, (photoCount ?? photos.length) - shown.length);
  const friends = meetup.friendsGoing ?? [];

  return (
    <FeedCard labelledBy={titleId} testId="activity-card">
      <header className="flex items-center gap-3 px-4 pt-3">
        {actor ? (
          <Link href={userProfilePath(locale, actor.userId)} tabIndex={-1} aria-hidden="true" className="shrink-0">
            <UserAvatar name={nameOf(actor.name)} sport={meetup.sport} pathBase={actor.avatarPathBase} className="size-10 text-sm" />
          </Link>
        ) : (
          <SportGlyph sport={meetup.sport} />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-card-foreground">
            {actor ? (
              t.rich('attended.text', {
                friend: nameOf(actor.name),
                strong: (chunks) => (
                  <Link href={userProfilePath(locale, actor.userId)} className="font-bold hover:underline">
                    {chunks}
                  </Link>
                ),
              })
            ) : (
              <span className="font-bold">{meetup.group?.name ?? t('meetup.personal')}</span>
            )}
          </p>
          <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <time dateTime={meetup.startsAt} className="shrink-0 tabular">
              {actor && ts ? ago(ts) : formatMeetupShort(meetup.startsAt, locale, timeZone)}
            </time>
            <span aria-hidden="true">·</span>
            <MapPin className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{meetup.municipality.name}</span>
          </p>
        </div>
        {actor && <SportGlyph sport={meetup.sport} className="size-8 [&_svg]:size-4" />}
      </header>

      <div className="px-4 pb-3">
        <h3 id={titleId} className="mt-2 text-lg font-bold leading-snug text-card-foreground">
          <Link href={href} className="hover:underline">
            {meetup.title}
          </Link>
        </h3>
        <FeedStats stats={stats} className="mt-2" />

        {shown.length > 0 && (
          <ul className="mt-3 grid grid-cols-4 gap-1" aria-label={t('photos.count', { count: photoCount ?? photos.length })}>
            {shown.map((photo, index) => {
              const last = index === shown.length - 1 && hiddenPhotos > 0;
              return (
                <li key={photo.id} className="relative overflow-hidden rounded-md">
                  <Link href={href} tabIndex={-1} aria-hidden="true" className="block">
                    <ResponsiveImage pathBase={photo.pathBase} alt="" size="thumb" sizes="25vw" className="aspect-square w-full" />
                    {last && (
                      <span className="absolute inset-0 flex items-center justify-center bg-scrim/60 text-sm font-extrabold text-scrim-foreground tabular">
                        +{hiddenPhotos}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground" data-testid="activity-people">
            {friends.length > 0 ? (
              <AvatarStack people={friends} extra={Math.max(0, people - friends.length)} />
            ) : (
              <UsersRound className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="tabular">{t('activity.people', { count: people })}</span>
          </p>
          <ExternalLinks
            links={[
              { field: 'strava', url: meetup.stravaUrl },
              { field: 'route', url: meetup.route?.url },
            ]}
          />
        </div>
      </div>
    </FeedCard>
  );
}
