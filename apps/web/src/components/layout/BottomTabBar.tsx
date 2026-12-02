'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { NavBadge, NavBadgeLabel, PRIVATE_NAV, isNavActive } from './private-nav';

/**
 * Mobile tab bar (below lg). Its height includes the safe area (h-bottom-nav), it sits under
 * dialogs (z-nav < z-overlay) and hides while the virtual keyboard is open (theme.css).
 */
export function BottomTabBar() {
  const t = useTranslations('private.nav');
  const locale = useLocale();
  const pathname = usePathname();
  const { badges } = useShellBadges();

  return (
    <nav
      aria-label={t('main')}
      data-ra-bottom-nav
      className="fixed inset-x-0 bottom-0 z-nav h-bottom-nav border-t border-border bg-card pb-safe lg:hidden"
    >
      <ul className="grid h-full grid-cols-5">
        {PRIVATE_NAV.map((item) => {
          const active = isNavActive(pathname, locale, item);
          const count = item.badge ? badges[item.badge] : 0;
          const Icon = item.icon;
          return (
            <li key={item.key} className="min-w-0">
              <Link
                href={`/${locale}${item.path}`}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full min-h-11 flex-col items-center justify-center gap-0.5 px-1 text-[0.6875rem] font-bold transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <span className="relative flex size-6 items-center justify-center">
                  <Icon className={cn('size-6', active && 'stroke-[2.5]')} aria-hidden="true" />
                  <NavBadge count={count} className="absolute -right-2.5 -top-1" />
                </span>
                <span className="max-w-full truncate">{t(item.key)}</span>
                <NavBadgeLabel count={count} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
