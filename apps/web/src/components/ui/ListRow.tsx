'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@rutamigo/ui';

export interface ListRowProps {
  href: string;
  title: string;
  /** Round avatar (or icon) on the left, about 44px. */
  leading: ReactNode;
  /** Small pills next to the title line (sport…). */
  meta?: ReactNode;
  /** Muted line under the title (town…). */
  subtitle?: ReactNode;
  /** Right of the title line (relationship pill, count). */
  aside?: ReactNode;
  /** Icon button on the right, outside the link (ListCardAction). */
  action?: ReactNode;
  /** Interactive last line (inline buttons). The link is then stretched under it. */
  footer?: ReactNode;
  highlighted?: boolean;
  className?: string;
}

/**
 * The dense row for people-like lists (Strava's athlete rows): a round avatar, name with a
 * small meta line and an action on the right. Same slots and link rules as ListCardShell
 * (never nested interactives), but no thumbnail column: about 64px tall instead of 96.
 */
export function ListRow({
  href,
  title,
  leading,
  meta,
  subtitle,
  aside,
  action,
  footer,
  highlighted = false,
  className,
}: ListRowProps) {
  const article = cn(
    'flex h-full min-h-16 items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors',
    highlighted
      ? 'border-primary bg-primary-soft'
      : 'border-border bg-card pointer-fine:hover:bg-muted/40',
    className
  );

  const content = (
    <>
      <span className="flex shrink-0" aria-hidden="true">
        {leading}
      </span>
      <div className={cn('flex min-w-0 flex-1 flex-col', action && 'pr-10')}>
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-base font-bold text-card-foreground">
            {title}
          </h3>
          {aside}
        </div>
        {(meta || subtitle) && (
          <div className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            {meta && <span className="flex shrink-0 items-center gap-1 text-xs">{meta}</span>}
            {subtitle && <span className="min-w-0 truncate">{subtitle}</span>}
          </div>
        )}
        {footer && <div className="relative z-[2] pt-2">{footer}</div>}
      </div>
    </>
  );

  return (
    <div className="relative h-full" data-testid="list-row">
      {footer ? (
        <article className={cn('relative', article)}>
          <Link href={href} aria-label={title} className="absolute inset-0 z-[1] rounded-lg" />
          {content}
        </article>
      ) : (
        <Link href={href} className="block h-full rounded-lg">
          <article className={article}>{content}</article>
        </Link>
      )}
      {action && <div className="absolute right-2.5 top-1/2 z-[3] -translate-y-1/2">{action}</div>}
    </div>
  );
}
