'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Right side of the landing header: "Sign in" + "Join" for guests, "My account" once signed in.
 * (The landing is static; only this bit depends on the session.)
 */
export function HeaderAccountLinks({ locale }: { locale: string }) {
  const t = useTranslations('nav');
  const { status } = useAuth();
  const signedIn = status === 'ready' || status === 'needsOnboarding' || status === 'error';

  const sun =
    'inline-flex min-h-11 items-center rounded-full bg-sun px-4 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5';

  if (signedIn) {
    return (
      <Link href={`/${locale}/private`} className={sun}>
        {t('account')}
      </Link>
    );
  }

  return (
    <>
      <Link
        href={`/${locale}/login`}
        className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-paper/90 transition-colors hover:text-sun"
      >
        {t('login')}
      </Link>
      <Link href={`/${locale}/register`} className={`${sun} hidden sm:inline-flex`}>
        {t('join')}
      </Link>
    </>
  );
}
