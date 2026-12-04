'use client';

import Link from 'next/link';
import { MapPinPlus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { buttonClass } from '@/components/ui/form';
import { ExploreEmpty } from '@/components/explore/ExploreSection';

/** The "near me" sections without a town in the profile: ask for it. */
export function CompleteTownCta() {
  const t = useTranslations('private.home.noTown');
  const locale = useLocale();
  return (
    <ExploreEmpty
      text={t('text')}
      action={
        <Link href={`/${locale}/private/settings/profile`} className={buttonClass('sun')}>
          <MapPinPlus aria-hidden="true" />
          {t('cta')}
        </Link>
      }
    />
  );
}
