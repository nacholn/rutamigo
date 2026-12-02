'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, LogOut } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Logo, cn } from '@rutamigo/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useUnsavedChangesGuard } from '@/contexts/UnsavedChangesContext';
import { initials } from '@/lib/utils';
import { NavBadge, NavBadgeLabel, PRIVATE_NAV, isNavActive } from './private-nav';

const iconButton =
  'relative flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

/** Sticky header of the private area: logo, desktop nav (lg+), notifications bell, account. */
export function PrivateHeader() {
  const t = useTranslations('private.nav');
  const common = useTranslations('common');
  const locale = useLocale();
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const { badges } = useShellBadges();
  const guard = useUnsavedChangesGuard();
  const notificationsHref = `/${locale}/private/notifications`;
  const onNotifications = pathname === notificationsHref || pathname.startsWith(`${notificationsHref}/`);

  const handleSignOut = () => {
    const leave = () => void signOut(`/${locale}`);
    if (guard) guard.confirmNavigation(leave);
    else leave();
  };

  return (
    <header className="sticky top-0 z-header border-b border-border bg-card">
      <div className="container-page flex h-header items-center justify-between gap-3">
        <Link href={`/${locale}/private`} className="rounded-lg" aria-label="Rutamigo">
          <Logo markClassName="size-8" textClassName="hidden text-lg sm:inline" />
        </Link>

        <nav aria-label={t('main')} className="hidden self-stretch lg:flex">
          {PRIVATE_NAV.map((item) => {
            const active = isNavActive(pathname, locale, item);
            const count = item.badge ? badges[item.badge] : 0;
            const Icon = item.icon;
            return (
              <Link
                key={item.key}
                href={`/${locale}${item.path}`}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex min-h-11 items-center gap-2 border-b-2 px-3 pt-0.5 text-sm font-bold transition-colors',
                  active
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                {t(item.key)}
                <NavBadge count={count} />
                <NavBadgeLabel count={count} />
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1">
          <Link
            href={notificationsHref}
            aria-current={onNotifications ? 'page' : undefined}
            className={cn(iconButton, onNotifications && 'bg-muted text-foreground')}
          >
            <Bell className="size-5" aria-hidden="true" />
            <span className="sr-only">{t('notifications')}</span>
            <NavBadgeLabel count={badges.notifications} />
            <NavBadge count={badges.notifications} className="absolute right-0.5 top-0.5" />
          </Link>
          {profile && (
            <span
              className="hidden size-8 items-center justify-center rounded-full bg-gradient-route text-sm font-extrabold text-paper lg:flex"
              aria-hidden="true"
            >
              {initials(profile.name)}
            </span>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            aria-label={common('signOut')}
            title={common('signOut')}
            className={iconButton}
          >
            <LogOut className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
