'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { displayName } from '@/lib/account';

/** `(name) => label`: a deleted person's stored name becomes "Deleted user" in the UI language. */
export function useDisplayName(): (name: string) => string {
  const t = useTranslations('account');
  return useCallback((name: string) => displayName(name, t), [t]);
}
