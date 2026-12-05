'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { signInWithGoogle, signInWithProviderNative, type AuthErrorKey } from '@/lib/auth';
import { isNativeBuild } from '@/lib/native/native-path';
import { Button } from '@/components/ui/form';

/**
 * "Continue with Google".
 * - Web: leaves for Google and comes back to /[locale]/auth/callback.
 * - Native app: the system account picker returns an ID token (Google refuses OAuth inside a
 *   WebView); the session starts in place and the page's useAccountRedirect moves on.
 */
export function GoogleButton({ next, onError }: { next?: string; onError: (error: AuthErrorKey) => void }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    if (isNativeBuild) {
      const { error } = await signInWithProviderNative('google');
      setLoading(false);
      if (error) onError(error);
      return;
    }
    const { error } = await signInWithGoogle(locale, next);
    // On success the browser is already leaving the page.
    if (error) {
      setLoading(false);
      onError(error);
    }
  };

  return (
    <Button variant="outline" className="w-full" loading={loading} onClick={handleClick}>
      {/* Google's own colours live in the static SVG, not in our components. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon, nothing to optimise */}
      {!loading && <img src="/icons/google.svg" alt="" className="size-5" />}
      {t('google')}
    </Button>
  );
}
