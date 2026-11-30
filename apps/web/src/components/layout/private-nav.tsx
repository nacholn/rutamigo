'use client';

import { CalendarDays, Compass, MessageCircle, UserRound, UsersRound, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import type { ShellBadges } from '@/contexts/ShellBadgesContext';
import { formatBadgeCount } from '@/lib/badges';

export type PrivateNavKey = 'explore' | 'meetups' | 'groups' | 'chat' | 'profile';

export interface PrivateNavItem {
  key: PrivateNavKey;
  /** Path after the locale prefix. */
  path: string;
  icon: LucideIcon;
  /** Counter shown on the tab (ShellBadgesContext). */
  badge?: keyof ShellBadges;
  /** Other sections (and their nested pages) that belong to this tab. */
  also?: readonly string[];
}

/** The private area's sections: mobile tab bar and desktop header nav, same order. */
export const PRIVATE_NAV: readonly PrivateNavItem[] = [
  { key: 'explore', path: '/private', icon: Compass, also: ['/private/people', '/private/rankings', '/private/routes'] },
  { key: 'meetups', path: '/private/meetups', icon: CalendarDays },
  { key: 'groups', path: '/private/groups', icon: UsersRound },
  { key: 'chat', path: '/private/chat', icon: MessageCircle, badge: 'chat' },
  { key: 'profile', path: '/private/profile', icon: UserRound, badge: 'friendRequests', also: ['/private/contacts'] },
];

const isUnder = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * Explore is only active on /private itself; the rest also on their nested pages. `also`
 * sections count too (People, Rankings and Routes → Explore, Contacts → Profile).
 */
export function isNavActive(pathname: string, locale: string, item: PrivateNavItem): boolean {
  const href = `/${locale}${item.path}`;
  if (item.also?.some((path) => isUnder(pathname, `/${locale}${path}`))) return true;
  if (item.key === 'explore') return pathname === href || pathname === `${href}/`;
  return isUnder(pathname, href);
}

/**
 * Counter bubble ("1"…"9", "9+"). The visible number is hidden from screen readers; the
 * parent gets the full phrase through `NavBadgeLabel`.
 */
export function NavBadge({ count, className }: { count: number; className?: string }) {
  const text = formatBadgeCount(count);
  if (!text) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="nav-badge"
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-extrabold leading-none text-primary-foreground ring-2 ring-background tabular',
        className
      )}
    >
      {text}
    </span>
  );
}

/** "3 new" for screen readers, next to a NavBadge. */
export function NavBadgeLabel({ count }: { count: number }) {
  const t = useTranslations('private.nav');
  const text = formatBadgeCount(count);
  if (!text) return null;
  return <span className="sr-only">{`, ${t('unread', { count: text })}`}</span>;
}
