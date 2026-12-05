'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Spinner } from '@/components/ui/form';
import { useAuth, type AuthStatus } from '@/contexts/AuthContext';

/** Where the app home sends each account status (null = still loading). */
function nativeHomeDestination(status: AuthStatus, locale: string): string | null {
  switch (status) {
    case 'loading':
      return null;
    case 'signedOut':
      return `/${locale}/login`;
    case 'blocked':
      return `/${locale}/login?reason=blocked`;
    case 'needsOnboarding':
      return `/${locale}/onboarding`;
    default:
      return `/${locale}/private`;
  }
}

/**
 * Native app home (replaces the public landing in the native build, docs/deployment/
 * FEATURE_NATIVE_APPS.md): signed-in users with a profile go to the app, a session without
 * profile to the onboarding, everyone else to login.
 */
export default function AppHomePage() {
  const locale = useLocale();
  const router = useRouter();
  const common = useTranslations('common');
  const { status } = useAuth();

  useEffect(() => {
    const destination = nativeHomeDestination(status, locale);
    if (destination) router.replace(destination);
  }, [status, locale, router]);

  return <Spinner label={common('loading')} />;
}
