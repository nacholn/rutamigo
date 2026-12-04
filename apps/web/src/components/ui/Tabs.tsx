'use client';

import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@rutamigo/ui';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** Counter bubble for news (hidden when 0). */
  badge?: number;
  /** Plain total shown after the label, even when 0 (e.g. participants per status). */
  count?: number;
}

export type TabsVariant = 'underline' | 'pill';

export interface TabsProps<T extends string> {
  items: readonly TabItem<T>[];
  active: T;
  /** URL of each tab (usually `?tab=x`, the default tab without the param). */
  hrefFor: (id: T) => string;
  /** `underline` (default): top-level page tabs. `pill`: segmented control inside a card. */
  variant?: TabsVariant;
  'aria-label': string;
  className?: string;
}

/**
 * URL-driven tabs (docs/guides/UI_PATTERNS.md). Each tab is a Link that replaces the history
 * entry and keeps the scroll, so switching tabs never piles up back-button steps.
 * Underline = Strava style: full-width row, optional icon above the label, 3px primary line
 * under the active tab, horizontal scroll when the tabs do not fit.
 */
export function Tabs<T extends string>({
  items,
  active,
  hrefFor,
  variant = 'underline',
  'aria-label': ariaLabel,
  className,
}: TabsProps<T>) {
  const underline = variant === 'underline';
  return (
    <nav
      aria-label={ariaLabel}
      className={cn('overflow-x-auto', underline && 'border-b border-border', className)}
    >
      <ul className={cn('flex min-w-max', underline ? 'w-full' : 'gap-1 rounded-full bg-muted p-1')}>
        {items.map((item) => {
          const isActive = item.id === active;
          const Icon = item.icon;
          const count = item.badge ?? 0;
          return (
            <li key={item.id} className="flex-1">
              <Link
                href={hrefFor(item.id)}
                replace
                scroll={false}
                aria-current={isActive ? 'page' : undefined}
                data-active={isActive || undefined}
                className={cn(
                  'flex min-h-11 items-center justify-center text-sm font-bold transition-colors',
                  underline
                    ? cn(
                        '-mb-px gap-1 whitespace-nowrap border-b-[3px] px-4 py-2',
                        Icon ? 'flex-col' : 'flex-row',
                        isActive
                          ? 'border-primary text-foreground'
                          : 'border-transparent text-muted-foreground hover:text-foreground'
                      )
                    : cn(
                        'gap-2 rounded-full px-4',
                        isActive
                          ? 'bg-foreground text-background shadow-card'
                          : 'text-muted-foreground hover:text-foreground'
                      )
                )}
              >
                {Icon && <Icon className="size-5" aria-hidden="true" />}
                <span className="inline-flex items-center gap-2">
                  {item.label}
                  {item.count !== undefined && <span className="tabular">{item.count}</span>}
                  <NavBadge count={count} />
                  <NavBadgeLabel count={count} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
