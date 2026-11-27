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
    'flex h-full min-h-24 overflow-hidden rounded-2xl border transition-shadow hover:shadow-card',
    highlighted ? 'border-primary bg-primary-soft' : 'border-border bg-card',
    className
  );

  const content = (
    <>
      {thumbnail !== undefined && (
        <div
          className={cn(
            'relative flex w-24 shrink-0 items-center justify-center self-stretch overflow-hidden [&_svg]:size-8',
            thumbnailClassName ?? 'bg-muted text-muted-foreground'
          )}
          aria-hidden="true"
        >
          {thumbnail}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col p-3">
        {hasMeta && (
          <div className={cn('flex min-h-7 items-start gap-2', action && 'pr-12')}>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm">{meta}</div>
            {aside}
          </div>
        )}
        <h3
          className={cn(
            'line-clamp-1 text-lg font-extrabold text-card-foreground',
            hasMeta && 'mt-1',
            action && !hasMeta && 'pr-12'
          )}
        >
          {title}
        </h3>
        {subtitle && <div className="mt-auto truncate pt-1 text-sm text-muted-foreground">{subtitle}</div>}
        {footer && <div className="relative z-[2] mt-auto pt-2">{footer}</div>}
      </div>
    </>
  );

  return (
    <div className="relative h-full">
      {footer ? (
        <article className={cn('relative', article)}>
          {/* Stretched link under the footer, so the footer's own links never nest in it. */}
          <Link href={href} aria-label={title} className="absolute inset-0 z-[1] rounded-2xl" />
          {content}
        </article>
      ) : (
        <Link href={href} className="block h-full rounded-2xl">
          <article className={article}>{content}</article>
        </Link>
      )}
      {action && <div className="absolute right-2 top-2 z-[3]">{action}</div>}
    </div>
  );
}

/** The round icon button for a card's `action` slot (44px target). A link when `href` is set. */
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
    'inline-flex size-11 items-center justify-center rounded-full border transition-colors disabled:opacity-60 [&_svg]:size-5',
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
