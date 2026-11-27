import type { SportSlug } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { avatarTint } from '@/lib/social';
import { initials } from '@/lib/utils';

const SIZES = {
  sm: 'size-12 text-base',
  lg: 'size-24 text-3xl sm:size-28',
} as const;

/**
 * Initials on the colour of the person's main sport. Decorative: the name is always next to
 * it. (Photos arrive with the uploads block; `avatarPathBase` is not served yet.)
 */
export function UserAvatar({
  name,
  sport,
  size = 'sm',
  className,
}: {
  name: string;
  sport: SportSlug | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-heading font-black',
        SIZES[size],
        avatarTint(sport),
        className
      )}
    >
      {initials(name) || '?'}
    </span>
  );
}
