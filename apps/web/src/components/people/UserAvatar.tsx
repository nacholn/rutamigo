'use client';

import { useEffect, useState } from 'react';
import { avatarUrl, imageSrcSetAttr, type SportSlug } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { apiSrcSet, apiUrl } from '@/lib/native/api-url';
import { avatarTint } from '@/lib/social';
import { initials } from '@/lib/utils';

const SIZES = {
  sm: 'size-12 text-base',
  lg: 'size-24 text-3xl sm:size-28',
} as const;

/** Rendered width per size, for srcSet (thumb 200 px covers sm even at 3x; lg takes small). */
const RENDERED = { sm: '48px', lg: '112px' } as const;

/**
 * The person's photo (`avatarPathBase`, thumb/small with srcSet) or, without one or when it
 * fails to load, their initials on the colour of their main sport. Decorative: the name is
 * always next to it.
 */
export function UserAvatar({
  name,
  sport,
  pathBase = null,
  size = 'sm',
  className,
}: {
  name: string;
  sport: SportSlug | null;
  pathBase?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [pathBase]);

  if (pathBase && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- pre-resized uploads (FEATURE_IMAGES.md)
      <img
        src={apiUrl(avatarUrl(pathBase, size === 'lg' ? 'small' : 'thumb'))}
        srcSet={apiSrcSet(imageSrcSetAttr(pathBase))}
        sizes={RENDERED[size]}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn('inline-block shrink-0 rounded-full bg-muted object-cover', SIZES[size], className)}
      />
    );
  }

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
