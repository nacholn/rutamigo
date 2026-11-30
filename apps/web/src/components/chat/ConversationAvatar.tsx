'use client';

import { UsersRound } from 'lucide-react';
import type { ConversationSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { UserAvatar } from '@/components/people/UserAvatar';
import { NEUTRAL_AVATAR_TINT, SPORT_AVATAR_TINT } from '@/lib/social';
import { initials } from '@/lib/utils';

const BOX = 'inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl';

/**
 * The picture of a conversation (decorative: the title is always next to it): the other
 * person's avatar, the group's main image (or a neutral tile) or the meetup's image on its
 * sport tint.
 */
export function ConversationAvatar({
  conversation,
  title,
  className,
}: {
  conversation: Pick<ConversationSummary, 'kind' | 'otherUser' | 'group' | 'meetup'>;
  title: string;
  className?: string;
}) {
  if (conversation.kind === 'dm') {
    const other = conversation.otherUser;
    return (
      <UserAvatar
        name={other?.name ?? title}
        sport={other?.primarySport ?? null}
        pathBase={other?.avatarPathBase ?? null}
        className={className}
      />
    );
  }

  const image = conversation.kind === 'group' ? conversation.group?.mainImagePathBase : conversation.meetup?.mainImagePathBase;
  const tint = conversation.kind === 'meetup' && conversation.meetup ? SPORT_AVATAR_TINT[conversation.meetup.sport] : NEUTRAL_AVATAR_TINT;

  return (
    <span aria-hidden="true" className={cn(BOX, tint, className)}>
      {image ? (
        <ResponsiveImage pathBase={image} alt="" size="thumb" sizes="48px" className="size-full" />
      ) : conversation.kind === 'group' ? (
        <UsersRound className="size-6" />
      ) : (
        <span className="font-heading text-base font-black">{initials(title) || '?'}</span>
      )}
    </span>
  );
}
