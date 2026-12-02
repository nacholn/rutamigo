'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, CloudOff, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { Button } from '@/components/ui/form';

/**
 * One block of the private home: icon + h2 title, an optional "See all" link and the body
 * (skeleton, list, ExploreEmpty or ExploreError). `card` is a flat bordered panel (side rails);
 * `feed` has no box, its items are the feed's own cards. `data-explore-section` lets tests
 * check the order.
 */
export function ExploreSection({
  id,
  icon,
  title,
  subtitle,
  seeAll,
  variant = 'card',
  children,
}: {
  /** Base of the heading id (aria-labelledby). */
  id: string;
  icon: ReactNode;
  title: string;
  /** One line under the heading (e.g. where the items come from). */
  subtitle?: string | null;
  seeAll?: { href: string; label: string } | null;
  variant?: 'card' | 'feed';
  children: ReactNode;
}) {
  const headingId = `explore-${id}`;
  return (
    <section
      aria-labelledby={headingId}
      data-explore-section={id}
      className={cn(variant === 'card' ? 'rounded-lg border border-border bg-card p-3 sm:p-4' : 'min-w-0')}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id={headingId} className="flex items-center gap-2 text-base font-bold [&_svg]:size-4.5 [&_svg]:text-primary">
          <span aria-hidden="true" className="flex">
            {icon}
          </span>
          {title}
        </h2>
        {seeAll && (
          <Link
            href={seeAll.href}
            className="-mr-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-sm font-bold text-primary hover:bg-primary-soft"
          >
            {seeAll.label}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>
      {subtitle && (
        <p className="-mt-1.5 text-xs font-semibold text-muted-foreground" data-testid="explore-subtitle">
          {subtitle}
        </p>
      )}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** Nothing to show yet: one line and the action that gets you somewhere. */
export function ExploreEmpty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}

/** The section failed to load: short message and Retry (the rest of Explore keeps working). */
export function ExploreError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('lists');
  const common = useTranslations('common');
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p className="flex items-center gap-2 font-semibold text-destructive">
        <CloudOff className="size-5 shrink-0" aria-hidden="true" />
        {t('errorTitle')}
      </p>
      <Button variant="outline" onClick={onRetry}>
        <RotateCw aria-hidden="true" />
        {common('retry')}
      </Button>
    </div>
  );
}
