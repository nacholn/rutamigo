'use client';

import { Compass, House, Plus, UserRound, UsersRound, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import type { ShellBadges } from '@/contexts/ShellBadgesContext';
import { formatBadgeCount } from '@/lib/badges';

export type PrivateNavKey = 'home' | 'explore' | 'create' | 'groups' | 'me';

export interface PrivateNavItem {
  key: PrivateNavKey;
  /** Path after the locale prefix; null for `create`, a button that opens the create sheet. */
  path: string | null;
  icon: LucideIcon;
  /** Counter shown on the tab (ShellBadgesContext). */
  badge?: keyof ShellBadges;
  /** Other sections (and their nested pages) that belong to this tab. */
  also?: readonly string[];
}

/**
 * The private area's sections, Strava style: Home · Explore · (+) · Groups · You. Same order
 * in the mobile tab bar and the desktop header nav (where `create` is the "Create" button).
 * Chat and notifications live in the header.
 */
export const PRIVATE_NAV: readonly PrivateNavItem[] = [
  { key: 'home', path: '/private', icon: House },
  {
    key: 'explore',
    path: '/private/explore',
    icon: Compass,
    also: ['/private/people', '/private/routes', '/private/rankings', '/private/meetups'],
  },
  { key: 'create', path: null, icon: Plus },
  { key: 'groups', path: '/private/groups', icon: UsersRound },
  {
    key: 'me',
    path: '/private/profile',
    icon: UserRound,
    badge: 'friendRequests',
    also: ['/private/contacts', '/private/settings'],
  },
];

/** Where a nav item links to (null for `create`). */
export const navHref = (locale: string, item: PrivateNavItem): string | null =>
  item.path === null ? null : `/${locale}${item.path}`;

const isUnder = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * Home is only active on /private itself; the rest also on their nested pages. `also`
 * sections count too (People, Routes, Rankings and Meetups → Explore; Contacts and Settings →
 * You). With `ownUserId`, your own public profile (/private/users/<id>) is You as well.
 * `create` is never active: it is not a page.
 */
export function isNavActive(pathname: string, locale: string, item: PrivateNavItem, ownUserId?: string | null): boolean {
  const href = navHref(locale, item);
  if (href === null) return false;
  if (item.also?.some((path) => isUnder(pathname, `/${locale}${path}`))) return true;
  if (item.key === 'me' && ownUserId && isUnder(pathname, `/${locale}/private/users/${ownUserId}`)) return true;
  if (item.key === 'home') return pathname === href || pathname === `${href}/`;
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
