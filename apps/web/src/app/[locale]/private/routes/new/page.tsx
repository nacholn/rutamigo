'use client';

import { useLocale, useTranslations } from 'next-intl';
import { RouteForm } from '@/components/routes/form/RouteForm';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { privateRoutesPath } from '@/lib/routes';

/** /[locale]/private/routes/new — upload a GPX or describe a manual route. */
export default function NewRoutePage() {
  const t = useTranslations('routes.form');
  const locale = useLocale();
  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('newTitle')} backFallbackHref={privateRoutesPath(locale)} />
      <h1 className="mb-6 text-3xl font-black sm:text-4xl">{t('newTitle')}</h1>
      <RouteForm />
    </div>
  );
}
