'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert, Spinner } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { accountDestination } from '@/hooks/useAccountRedirect';
import { exchangeAuthCode, verifyEmailToken, type AuthErrorKey } from '@/lib/auth';
import { CALLBACK_TIMEOUT_MS, hasAuthError, isEmailOtpType } from '@/lib/auth-links';
import { safeReturnUrl } from '@/lib/utils';

/**
 * Landing of every Supabase link:
 * - `?token_hash=&type=` (custom email templates via /auth/confirm, any device) → verifyOtp;
 * - `?code=` (PKCE: Google and default templates, same browser only) → code exchange.
 * Then the user goes on to `next` (recovery → reset-password) or wherever their account status
 * belongs (onboarding or the app).
 */
function Callback() {
  const t = useTranslations('auth');
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const { status } = useAuth();
  const [failed, setFailed] = useState<AuthErrorKey | null>(null);
  const [verified, setVerified] = useState(false);
  const started = useRef(false);

  const type = params.get('type');
  const next =
    type === 'recovery' ? `/${locale}/reset-password` : safeReturnUrl(params.get('next'), '');

  useEffect(() => {
    // React strict mode runs effects twice in dev: a code or token can only be used once.
    if (started.current) return;
    started.current = true;

    if (hasAuthError(window.location.search, window.location.hash)) {
      setFailed('linkExpired');
      return;
    }

    const tokenHash = params.get('token_hash');
    const code = params.get('code');
    const done = ({ error }: { error: AuthErrorKey | null }) =>
      error ? setFailed(error) : setVerified(true);

    if (tokenHash && isEmailOtpType(type)) verifyEmailToken(tokenHash, type).then(done);
    else if (code) exchangeAuthCode(code).then(done);
    else setFailed('generic');
  }, [params, type]);

  // Nobody gets stuck on the spinner: leaving the page unmounts this timer.
  useEffect(() => {
    if (failed) return;
    const timer = setTimeout(() => setFailed('linkExpired'), CALLBACK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  useEffect(() => {
    // signedOut right after verifying = the session event has not arrived yet: wait (timeout).
    if (!verified || failed || status === 'loading' || status === 'signedOut') return;
    if (next && status !== 'blocked') return router.replace(next);
    const destination = accountDestination('guest', status, { locale, pathname: '', next: null });
    router.replace(destination ?? `/${locale}/login?reason=blocked`);
  }, [verified, failed, status, next, locale, router]);

  if (!failed) return <Spinner label={t('callback.working')} />;

  return (
    <AuthShell title={t('callback.failed')}>
      <div className="space-y-6">
        <Alert>{t(`errors.${failed}`)}</Alert>
        <Link href={`/${locale}/login`} className="font-bold text-primary hover:underline">
          {t('callback.backToLogin')}
        </Link>
      </div>
    </AuthShell>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense>
      <Callback />
    </Suspense>
  );
}
