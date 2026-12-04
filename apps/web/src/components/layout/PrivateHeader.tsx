'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, LogOut, MessageCircle, Plus, Settings } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Logo, cn } from '@rutamigo/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useUnsavedChangesGuard } from '@/contexts/UnsavedChangesContext';
import { CreateSheet } from './CreateSheet';
import { NavAvatar } from './NavAvatar';
import { NavBadge, NavBadgeLabel, PRIVATE_NAV, isNavActive, navHref } from './private-nav';

const iconButton =
  'press relative flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground';

const isUnder = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * Sticky header of the private area. Left: logo. Right: Chat (with its badge) and the
 * notifications bell. On the You tab (/private/profile) the mobile actions turn Strava-like:
 * (+) create and the Settings cog. From lg the header also carries the main nav (Home,
 * Explore, Create, Groups, You) and sign out.
 */
export function PrivateHeader() {
  const t = useTranslations('private.nav');
  const common = useTranslations('common');
  const locale = useLocale();
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const { badges } = useShellBadges();
  const guard = useUnsavedChangesGuard();
  const [creating, setCreating] = useState(false);
  const notificationsHref = `/${locale}/private/notifications`;
  const chatHref = `/${locale}/private/chat`;
  const settingsHref = `/${locale}/private/settings`;
  const onNotifications = isUnder(pathname, notificationsHref);
  const onChat = isUnder(pathname, chatHref);
  const onProfile = pathname === `/${locale}/private/profile`;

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
            const href = navHref(locale, item);
            if (href === null) {
              return (
                <div key={item.key} className="flex items-center px-2">
                  <button
                    type="button"
                    onClick={() => setCreating(true)}
                    aria-haspopup="dialog"
                    aria-expanded={creating}
                    className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-gradient-route px-4 text-sm font-extrabold text-paper shadow-card"
                  >
                    <Plus className="size-5" aria-hidden="true" />
                    {t('create')}
                  </button>
                </div>
              );
            }
            const active = isNavActive(pathname, locale, item, profile?.userId);
            const count = item.badge ? badges[item.badge] : 0;
            const Icon = item.icon;
            return (
              <Link
                key={item.key}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex min-h-11 items-center gap-2 border-b-2 px-3 pt-0.5 text-sm font-bold transition-colors',
                  active
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {item.key === 'me' ? (
                  <NavAvatar active={active} className="size-6" />
                ) : (
                  <Icon className="size-5" aria-hidden="true" />
                )}
                {t(item.key)}
                <NavBadge count={count} />
                <NavBadgeLabel count={count} />
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1">
          {onProfile && (
            <>
              <button
                type="button"
                onClick={() => setCreating(true)}
                aria-label={t('create')}
                aria-haspopup="dialog"
                aria-expanded={creating}
                className={cn(iconButton, 'lg:hidden')}
              >
                <Plus className="size-5" aria-hidden="true" />
              </button>
              <Link href={settingsHref} aria-label={t('settings')} title={t('settings')} className={iconButton}>
                <Settings className="size-5" aria-hidden="true" />
              </Link>
            </>
          )}
          <Link
            href={chatHref}
            aria-current={onChat ? 'page' : undefined}
            className={cn(iconButton, onChat && 'bg-muted text-foreground', onProfile && 'hidden lg:flex')}
          >
            <MessageCircle className="size-5" aria-hidden="true" />
            <span className="sr-only">{t('chat')}</span>
            <NavBadgeLabel count={badges.chat} />
            <NavBadge count={badges.chat} className="absolute right-0.5 top-0.5" />
          </Link>
          <Link
            href={notificationsHref}
            aria-current={onNotifications ? 'page' : undefined}
            className={cn(iconButton, onNotifications && 'bg-muted text-foreground', onProfile && 'hidden lg:flex')}
          >
            <Bell className="size-5" aria-hidden="true" />
            <span className="sr-only">{t('notifications')}</span>
            <NavBadgeLabel count={badges.notifications} />
            <NavBadge count={badges.notifications} className="absolute right-0.5 top-0.5" />
          </Link>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label={common('signOut')}
            title={common('signOut')}
            className={cn(iconButton, 'hidden lg:flex')}
          >
            <LogOut className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <CreateSheet open={creating} onClose={() => setCreating(false)} />
    </header>
  );
}
