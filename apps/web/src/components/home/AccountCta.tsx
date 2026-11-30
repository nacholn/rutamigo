'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useAuth, type AuthStatus } from '@/contexts/AuthContext';

/** Where the landing's main CTA leads for each account status (guests and "loading" → register). */
export function accountCtaTarget(status: AuthStatus): 'register' | 'onboarding' | 'meetups' {
  if (status === 'ready' || status === 'error') return 'meetups';
  if (status === 'needsOnboarding') return 'onboarding';
  return 'register';
}

const HREF = {
  register: (locale: string) => `/${locale}/register`,
  onboarding: (locale: string) => `/${locale}/onboarding`,
  meetups: (locale: string) => `/${locale}/private/meetups?tab=going`,
};

/**
 * The landing CTA. The page is static (ISR) and the session lives in the browser, so it renders
 * the guest CTA and swaps label + link once AuthContext knows the account: no blocking loader,
 * no redirect flicker (docs/features/FEATURE_HOME.md).
 */
export function AccountCta({
  locale,
  labels,
  className,
  iconClassName,
}: {
  locale: string;
  /** Already translated by the server page. */
  labels: Record<'register' | 'onboarding' | 'meetups', string>;
  className: string;
  iconClassName?: string;
}) {
  const { status } = useAuth();
  const target = accountCtaTarget(status);

  return (
    <Link href={HREF[target](locale)} className={className}>
      {labels[target]}
      <ArrowRight className={iconClassName} aria-hidden="true" />
    </Link>
  );
}
