'use client';

import { UserRound } from 'lucide-react';
import { cn } from '@rutamigo/ui';
import { UserAvatar } from '@/components/people/UserAvatar';
import { useAuth } from '@/contexts/AuthContext';

/**
 * The "You" tab icon: the signed-in user's photo (or initials) as a small circle, ringed in
 * primary when the tab is active. Falls back to the UserRound icon without a profile.
 */
export function NavAvatar({ active, className }: { active: boolean; className?: string }) {
  const { profile } = useAuth();
  if (!profile) {
    return <UserRound className={cn('size-6', active && 'stroke-[2.5]', className)} aria-hidden="true" />;
  }
  return (
    <UserAvatar
      name={profile.name}
      sport={profile.sports?.[0]?.sport ?? null}
      pathBase={profile.avatarPathBase}
      className={cn(
        'size-7 text-xs ring-offset-2 ring-offset-card',
        active ? 'ring-2 ring-primary' : 'ring-1 ring-border',
        className
      )}
    />
  );
}
