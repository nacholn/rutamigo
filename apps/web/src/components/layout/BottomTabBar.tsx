'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { CreateSheet } from './CreateSheet';
import { NavAvatar } from './NavAvatar';
import { NavBadge, NavBadgeLabel, PRIVATE_NAV, isNavActive, navHref } from './private-nav';

/**
 * Mobile tab bar (below lg): Home · Explore · (+) · Groups · You, five equal columns. The (+)
 * is a raised gradient button that opens the create sheet; You shows the user's avatar. Its
 * height includes the safe area (h-bottom-nav), it sits under dialogs (z-nav < z-overlay) and
 * hides while the virtual keyboard is open (theme.css).
 */
export function BottomTabBar() {
  const t = useTranslations('private.nav');
  const locale = useLocale();
  const pathname = usePathname();
  const { profile } = useAuth();
  const { badges } = useShellBadges();
  const [creating, setCreating] = useState(false);

  return (
    <nav
      aria-label={t('main')}
      data-ra-bottom-nav
      className="fixed inset-x-0 bottom-0 z-nav h-bottom-nav border-t border-border bg-card pb-safe lg:hidden"
    >
      <ul className="grid h-full grid-cols-5">
        {PRIVATE_NAV.map((item) => {
          const href = navHref(locale, item);
          if (href === null) {
            return (
              <li key={item.key} className="flex min-w-0 items-start justify-center">
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  aria-label={t('create')}
                  aria-haspopup="dialog"
                  aria-expanded={creating}
                  className="press -mt-4 flex size-14 items-center justify-center rounded-full bg-gradient-route text-paper shadow-raised ring-4 ring-card"
                >
                  <Plus className="size-7 stroke-[2.75]" aria-hidden="true" />
                </button>
              </li>
            );
          }
          const active = isNavActive(pathname, locale, item, profile?.userId);
          const count = item.badge ? badges[item.badge] : 0;
          const Icon = item.icon;
          return (
            <li key={item.key} className="min-w-0">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full min-h-11 flex-col items-center justify-center gap-0.5 px-1 text-[0.6875rem] font-bold transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <span className="relative flex size-7 items-center justify-center">
                  {item.key === 'me' ? (
                    <NavAvatar active={active} />
                  ) : (
                    <Icon className={cn('size-6', active && 'stroke-[2.5]')} aria-hidden="true" />
                  )}
                  <NavBadge count={count} className="absolute -right-2.5 -top-1" />
                </span>
                <span className="max-w-full truncate">{t(item.key)}</span>
                <NavBadgeLabel count={count} />
              </Link>
            </li>
          );
        })}
      </ul>
      <CreateSheet open={creating} onClose={() => setCreating(false)} />
    </nav>
  );
}
