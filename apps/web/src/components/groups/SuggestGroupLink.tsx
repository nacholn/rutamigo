'use client';

import Link from 'next/link';
import { Lightbulb } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { buttonClass } from '@/components/ui/form';

/** "Suggest a group" (groups are created by the platform's admins from suggestions). */
export function SuggestGroupLink({ variant = 'sun' }: { variant?: 'sun' | 'outline' }) {
  const t = useTranslations('groups');
  const locale = useLocale();
  return (
    <Link href={`/${locale}/private/groups/suggestions/new`} className={buttonClass(variant, 'h-11 px-5 text-sm')}>
      <Lightbulb aria-hidden="true" />
      {t('suggest.cta')}
    </Link>
  );
}
