'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useAuth, type AuthStatus } from '@/contexts/AuthContext';
import { safeReturnUrl } from '@/lib/utils';

/**
 * Where each account status belongs. `null` = stay on this page.
 * - guest pages (login, register…): signed-in users go on to `next`, the app or the onboarding
 * - onboarding: only for a session without profile
 * - private pages: only for a session with profile
 */
export function accountDestination(
  page: 'guest' | 'onboarding' | 'private',
  status: AuthStatus,
  { locale, pathname, next }: { locale: string; pathname: string; next?: string | null }
): string | null {
  const home = `/${locale}/private`;
  const onboarding = `/${locale}/onboarding`;
  const login = `/${locale}/login`;

  if (status === 'loading') return null;

  if (page === 'guest') {
    if (status === 'ready' || status === 'error') return safeReturnUrl(next, home);
    if (status === 'needsOnboarding') return onboarding;
    return null;
  }

  if (status === 'signedOut') return `${login}?next=${encodeURIComponent(pathname)}`;
  if (status === 'blocked') return `${login}?reason=blocked`;
  if (page === 'onboarding' && status === 'ready') return home;
  if (page === 'private' && status === 'needsOnboarding') return onboarding;
  return null;
}

/** Sends the user where their account status belongs; returns the status to render on. */
export function useAccountRedirect(
  page: 'guest' | 'onboarding' | 'private',
  { next, paused = false }: { next?: string | null; paused?: boolean } = {}
): AuthStatus {
  const { status } = useAuth();
  const router = useRouter();
  const locale = useLocale();
  const pathname = usePathname();

  useEffect(() => {
    if (paused) return;
    const destination = accountDestination(page, status, { locale, pathname, next });
    if (destination) router.replace(destination);
  }, [page, status, locale, pathname, next, paused, router]);

  return status;
}
