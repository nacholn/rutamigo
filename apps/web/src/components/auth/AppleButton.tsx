'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { signInWithProviderNative, type AuthErrorKey } from '@/lib/auth';
import { isNativeIos } from '@/lib/native/native-apple';
import { isNativeBuild } from '@/lib/native/native-path';
import { Button } from '@/components/ui/form';

/**
 * "Continue with Apple", only inside the iOS app (App Store guideline 4.8: an app that offers
 * Google sign-in must offer Sign in with Apple). The Apple ID sheet returns an ID token; the
 * session starts in place and the page's useAccountRedirect moves on. Renders nothing elsewhere.
 */
export function AppleButton({ onError }: { onError: (error: AuthErrorKey) => void }) {
  const t = useTranslations('auth');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isNativeBuild) return;
    let active = true;
    isNativeIos()
      .then((ios) => active && setVisible(ios))
      .catch(() => active && setVisible(false));
    return () => {
      active = false;
    };
  }, []);

  if (!visible) return null;

  const handleClick = async () => {
    setLoading(true);
    const { error } = await signInWithProviderNative('apple');
    setLoading(false);
    if (error) onError(error);
  };

  return (
    <Button variant="outline" className="w-full" loading={loading} onClick={handleClick}>
      {!loading && (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-current">
          <path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.2 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.67-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.31-.89-2.33-3.54zM14.18 6.13c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.69-.93 2.69.98.08 1.98-.5 2.59-1.23z" />
        </svg>
      )}
      {t('apple')}
    </Button>
  );
}
