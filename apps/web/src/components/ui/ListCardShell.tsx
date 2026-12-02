'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@rutamigo/ui';

export interface ListCardShellProps {
  href: string;
  title: string;
  /** Image or icon on the left (an <img>, an avatar or a lucide icon). */
  thumbnail?: ReactNode;
  /** Colours of the thumbnail box, e.g. 'bg-sport-trail-soft text-sport-trail-strong'. */
  thumbnailClassName?: string;
  /** Pills and short facts above the title (SportBadge, date…). */
  meta?: ReactNode;
  /** Muted line under the title (place, members…). */
  subtitle?: ReactNode;
  /** Right side of the meta line (faces, counts). */
  aside?: ReactNode;
  /**
   * Icon button in the top-right corner (join, save…). Rendered outside the link, so it never
   * navigates and interactive elements never nest. Use ListCardAction.
   */
  action?: ReactNode;
  /**
   * Interactive last line (chips with their own links). With a footer the card's link is
   * stretched over the card instead of wrapping it.
   */
  footer?: ReactNode;
  /** Tinted card, e.g. meetups you are going to. */
  highlighted?: boolean;
  className?: string;
}

/**
 * The one card of every private list (meetups, groups, people, routes): thumbnail on the
 * left, meta line, one-line title and a muted subtitle. Do not fork it: add a slot instead.
 */
export function ListCardShell({
  href,
  title,
  thumbnail,
  thumbnailClassName,
  meta,
  subtitle,
  aside,
  action,
  footer,
  highlighted = false,
  className,
}: ListCardShellProps) {
  const hasMeta = Boolean(meta || aside);
  const article = cn(
    'flex h-full min-h-20 overflow-hidden rounded-lg border transition-colors',
    highlighted ? 'border-primary bg-primary-soft' : 'border-border bg-card pointer-fine:hover:bg-muted/40',
    className
  );

  const content = (
    <>
      {thumbnail !== undefined && (
        <div
          className={cn(
            'relative flex w-20 shrink-0 items-center justify-center self-stretch overflow-hidden [&_svg]:size-7',
            thumbnailClassName ?? 'bg-muted text-muted-foreground'
          )}
          aria-hidden="true"
        >
          {thumbnail}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col p-2.5">
        {hasMeta && (
          <div className={cn('flex min-h-6 items-start gap-2', action && 'pr-10')}>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs">{meta}</div>
            {aside}
          </div>
        )}
        <h3
          className={cn(
            'line-clamp-1 text-base font-bold text-card-foreground',
            hasMeta && 'mt-0.5',
            action && !hasMeta && 'pr-10'
          )}
        >
          {title}
        </h3>
        {subtitle && <div className="mt-auto truncate pt-0.5 text-sm text-muted-foreground">{subtitle}</div>}
        {footer && <div className="relative z-[2] mt-auto pt-2">{footer}</div>}
      </div>
    </>
  );

  return (
    <div className="relative h-full">
      {footer ? (
        <article className={cn('relative', article)}>
          {/* Stretched link under the footer, so the footer's own links never nest in it. */}
          <Link href={href} aria-label={title} className="absolute inset-0 z-[1] rounded-lg" />
          {content}
        </article>
      ) : (
        <Link href={href} className="block h-full rounded-lg">
          <article className={article}>{content}</article>
        </Link>
      )}
      {action && <div className="absolute right-2 top-2 z-[3]">{action}</div>}
    </div>
  );
}

/**
 * The round icon button for a card's `action` slot: 36px visible, 44px target (the ::before).
 * A link when `href` is set.
 */
export function ListCardAction({
  label,
  icon,
  onClick,
  href,
  disabled = false,
  done = false,
}: {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  /** Filled once the action is done (joined, request sent). */
  done?: boolean;
}) {
  const classes = cn(
    "press relative inline-flex size-9 items-center justify-center rounded-full border before:absolute before:-inset-1 before:content-[''] disabled:opacity-60 [&_svg]:size-4.5",
    done ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-primary hover:bg-primary-soft'
  );
  if (href) {
    return (
      <Link href={href} aria-label={label} title={label} className={classes}>
        {icon}
      </Link>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={done}
      onClick={onClick}
      disabled={disabled}
      className={classes}
    >
      {icon}
    </button>
  );
}
