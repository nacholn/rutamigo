'use client';

import { CloudOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';

/** The session is fine but the profile could not be loaded (network or server error). */
export function AccountError() {
  const t = useTranslations('private.error');
  const common = useTranslations('common');
  const locale = useLocale();
  const { reloadProfile, signOut } = useAuth();

  return (
    <div role="alert" className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <CloudOff className="size-7" aria-hidden="true" />
      </span>
      <h1 className="text-2xl font-black">{t('title')}</h1>
      <p className="max-w-sm text-muted-foreground">{t('text')}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button variant="sun" onClick={() => void reloadProfile()}>
          {common('retry')}
        </Button>
        <Button variant="ghost" onClick={() => void signOut(`/${locale}`)}>
          {common('signOut')}
        </Button>
      </div>
    </div>
  );
}
