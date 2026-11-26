'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, LogOut, UserRound, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Logo, cn } from '@rutamigo/ui';
import { AccountError } from '@/components/auth/AccountError';
import { Spinner } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountRedirect } from '@/hooks/useAccountRedirect';
import { initials } from '@/lib/utils';

/** Guard + chrome of every /[locale]/private page: only signed-in users with a profile. */
export function PrivateShell({ children }: { children: ReactNode }) {
  const t = useTranslations('private.nav');
  const common = useTranslations('common');
  const locale = useLocale();
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const status = useAccountRedirect('private');

  if (status === 'error') return <AccountError />;
  if (status !== 'ready' || !profile) return <Spinner label={common('loading')} />;

  const nav: { href: string; label: string; icon: LucideIcon }[] = [
    { href: `/${locale}/private`, label: t('home'), icon: Home },
    { href: `/${locale}/private/profile`, label: t('profile'), icon: UserRound },
  ];
  const isActive = (href: string) =>
    href === `/${locale}/private` ? pathname === href : pathname.startsWith(href);

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
        <div className="container-page flex h-header items-center justify-between gap-3">
          <Link href={`/${locale}/private`} className="rounded-lg" aria-label="Rutamigo">
            <Logo markClassName="size-9" textClassName="hidden text-xl sm:inline" />
          </Link>

          <nav aria-label={t('main')} className="flex items-center gap-1">
            {nav.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={isActive(href) ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold transition-colors sm:px-4',
                  isActive(href) ? 'bg-ink text-paper' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{label}</span>
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-1">
            <span
              className="hidden size-9 items-center justify-center rounded-full bg-gradient-route text-sm font-extrabold text-paper sm:flex"
              aria-hidden="true"
            >
              {initials(profile.name)}
            </span>
            <button
              type="button"
              onClick={() => void signOut(`/${locale}`)}
              aria-label={common('signOut')}
              title={common('signOut')}
              className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <LogOut className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <main className="container-page py-8 pb-16">{children}</main>
    </div>
  );
}
