'use client';

import type { FeedPerson } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { UserAvatar } from './UserAvatar';

/**
 * 2–5 overlapping faces (UI_PATTERNS.md, "Personas"): each with a `ring-card` so they read as
 * separate on any surface, plus an optional "+N" bubble. Decorative: the names are always in the
 * text next to it.
 */
export function AvatarStack({
  people,
  extra = 0,
  max = 3,
  className,
}: {
  people: readonly Pick<FeedPerson, 'userId' | 'name' | 'avatarPathBase'>[];
  /** People not shown (the "+N" bubble); 0 hides it. */
  extra?: number;
  max?: number;
  className?: string;
}) {
  const shown = people.slice(0, max);
  if (shown.length === 0 && extra <= 0) return null;
  return (
    <span aria-hidden="true" data-testid="avatar-stack" className={cn('flex shrink-0 items-center -space-x-2', className)}>
      {shown.map((person) => (
        <UserAvatar
          key={person.userId}
          name={person.name}
          sport={null}
          pathBase={person.avatarPathBase}
          className="size-7 text-xs ring-2 ring-card"
        />
      ))}
      {extra > 0 && (
        <span className="inline-flex size-7 items-center justify-center rounded-full bg-muted text-xs font-extrabold text-muted-foreground ring-2 ring-card tabular">
          +{extra > 99 ? 99 : extra}
        </span>
      )}
    </span>
  );
}
