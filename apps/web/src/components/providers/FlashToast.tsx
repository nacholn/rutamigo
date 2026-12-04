'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from '@rutamigo/ui';
import { takeFlashToast } from '@/lib/account';

/**
 * Shows, once, a toast left by the previous page before a full reload (signing out after
 * deleting the account). Mounted after the Toaster so it is already listening.
 */
export function FlashToast() {
  const t = useTranslations('account');

  useEffect(() => {
    const key = takeFlashToast();
    // No cleanup on purpose: the key is consumed, so a Strict Mode re-run must not cancel it.
    if (key === 'accountDeleted') setTimeout(() => toast.success(t('delete.done')), 0);
  }, [t]);

  return null;
}
