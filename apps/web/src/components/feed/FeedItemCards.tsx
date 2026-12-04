'use client';

import Link from 'next/link';
import { Camera, ChevronRight, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { FeedGroupJoinItem, FeedItem, FeedPhotosItem } from '@rutamigo/config';
import { FEED_PHOTOS_MAX } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { useDisplayName } from '@/hooks/useDisplayName';
import { privateGroupPath } from '@/lib/groups';
import { privateMeetupPath } from '@/lib/meetups';
import { ActivityCard } from './ActivityCard';
import { FeedCard, SportGlyph, useRelativeTime } from './FeedParts';
import { FeedMeetupCard } from './FeedMeetupCard';

/** One feed item, by its `type` (docs/features/FEATURE_FEED.md). */
export function FeedItemCard({ item, timeZone }: { item: FeedItem; timeZone: string }) {
  const locale = useLocale();
  switch (item.type) {
    case 'meetup':
      return item.meetup.status === 'finished' ? (
        <ActivityCard meetup={item.meetup} href={privateMeetupPath(locale, item.meetup.id)} timeZone={timeZone} />
      ) : (
        <FeedMeetupCard meetup={item.meetup} href={privateMeetupPath(locale, item.meetup.id)} timeZone={timeZone} ts={item.ts} />
      );
    case 'photos':
      return <FeedPhotosCard item={item} />;
    case 'group_join':
      return <FeedGroupJoinCard item={item} />;
    case 'attended':
      return (
        <ActivityCard
          meetup={item.meetup}
          href={privateMeetupPath(locale, item.meetup.id)}
          timeZone={timeZone}
          actor={item.friend}
          ts={item.ts}
        />
      );
    default:
      return null;
  }
}

/** "Photos of <meetup>": up to four in a 2×2 grid, "+N" over the last when there are more. */
export function FeedPhotosCard({ item }: { item: FeedPhotosItem }) {
  const t = useTranslations('feed.photos');
  const locale = useLocale();
  const ago = useRelativeTime();
  const nameOf = useDisplayName();
  const href = privateMeetupPath(locale, item.meetup.id);
  const shown = item.photos.slice(0, FEED_PHOTOS_MAX);
  const hidden = Math.max(0, item.photoCount - shown.length);
  const titleId = `feed-photos-${item.meetup.id}`;

  return (
    <FeedCard labelledBy={titleId} testId="feed-photos">
      <header className="flex items-center gap-3 px-4 pb-2 pt-3">
        <SportGlyph sport={item.meetup.sport} />
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="truncate text-base font-bold text-card-foreground">
            <Link href={href} className="hover:underline">
              {t('title', { meetup: item.meetup.title })}
            </Link>
          </h3>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Camera className="size-3 shrink-0" aria-hidden="true" />
            <span className="tabular">{t('count', { count: item.photoCount })}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={item.ts}>{ago(item.ts)}</time>
          </p>
        </div>
      </header>
      <ul className={cn('grid gap-0.5', shown.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
        {shown.map((photo, index) => {
          const last = index === shown.length - 1 && hidden > 0;
          return (
            <li key={photo.id} className={cn('relative', shown.length === 3 && index === 0 && 'row-span-2')}>
              <Link href={href} className="block size-full" aria-label={last ? t('more', { count: hidden }) : undefined}>
                <ResponsiveImage
                  pathBase={photo.pathBase}
                  alt={photo.authorName ? t('alt', { author: nameOf(photo.authorName) }) : t('altNoAuthor')}
                  size="small"
                  sizes="(min-width: 640px) 288px, 50vw"
                  className={cn('w-full', shown.length === 1 ? 'aspect-[2/1]' : shown.length === 3 && index === 0 ? 'h-full' : 'aspect-square')}
                />
                {last && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center bg-scrim/60 font-heading text-2xl font-black text-scrim-foreground tabular"
                  >
                    +{hidden}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </FeedCard>
  );
}

/** "<friend> joined <group>": the friend's face, the group's image, members and "See group". */
export function FeedGroupJoinCard({ item }: { item: FeedGroupJoinItem }) {
  const t = useTranslations('feed.groupJoin');
  const locale = useLocale();
  const ago = useRelativeTime();
  const nameOf = useDisplayName();
  const groupHref = privateGroupPath(locale, item.group.slug);
  const friendHref = userProfilePath(locale, item.friend.userId);
  const titleId = `feed-group-${item.group.id}-${item.friend.userId}`;

  return (
    <FeedCard labelledBy={titleId} testId="feed-group-join">
      <div className="flex items-center gap-3 px-4 py-3">
        <Link href={friendHref} tabIndex={-1} aria-hidden="true" className="shrink-0">
          <UserAvatar name={nameOf(item.friend.name)} sport={null} pathBase={item.friend.avatarPathBase} className="size-10 text-sm" />
        </Link>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="text-sm font-normal text-card-foreground">
            {t.rich('text', {
              friend: nameOf(item.friend.name),
              group: item.group.name,
              person: (chunks) => (
                <Link href={friendHref} className="font-bold hover:underline">
                  {chunks}
                </Link>
              ),
              place: (chunks) => (
                <Link href={groupHref} className="font-bold hover:underline">
                  {chunks}
                </Link>
              ),
            })}
          </h3>
          <p className="text-xs text-muted-foreground">
            <time dateTime={item.ts}>{ago(item.ts)}</time>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-border px-4 py-2">
        <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary-soft text-secondary">
          {item.group.mainImagePathBase ? (
            <ResponsiveImage pathBase={item.group.mainImagePathBase} alt="" size="thumb" sizes="48px" className="absolute inset-0 size-full" />
          ) : (
            <UsersRound className="size-6" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-card-foreground">{item.group.name}</p>
          <p className="text-xs text-muted-foreground tabular">{t('members', { count: item.group.memberCount })}</p>
        </div>
        <Link
          href={groupHref}
          className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          {t('open')}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </FeedCard>
  );
}
