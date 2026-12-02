'use client';

import { Children, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

/** The home feed's column of activity cards (FeedMeetupCard), 8px apart like Strava. */
export function FeedList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="space-y-2" aria-label={label}>
      {Children.map(children, (child) =>
        child === null || child === undefined || child === false ? null : <li>{child}</li>
      )}
    </ul>
  );
}

/** Empty, error and CTA states inside the feed: one flat panel, full-bleed on mobile. */
export function FeedPanel({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 border-y border-border bg-card px-4 py-4 sm:mx-0 sm:rounded-lg sm:border-x">
      {children}
    </div>
  );
}

/** Placeholder activity cards while the feed loads. */
export function FeedSkeleton({ count = 2, label }: { count?: number; label?: string }) {
  const t = useTranslations('common');
  return (
    <div role="status" aria-busy="true" className="space-y-2">
      <span className="sr-only">{label ?? t('loading')}</span>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="-mx-4 h-44 animate-pulse border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x"
        />
      ))}
    </div>
  );
}
