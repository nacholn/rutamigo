'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { signInWithGoogle, type AuthErrorKey } from '@/lib/auth';
import { Button } from '@/components/ui/form';

/** "Continue with Google": leaves for Google and comes back to /[locale]/auth/callback. */
export function GoogleButton({ next, onError }: { next?: string; onError: (error: AuthErrorKey) => void }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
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
