'use client';

import Link from 'next/link';
import { Compass } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { MeetupPageSkeleton } from '@/components/meetups/MeetupStates';
import { RouteForm } from '@/components/routes/form/RouteForm';
import { RouteNotFound } from '@/components/routes/RouteNotFound';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, buttonClass } from '@/components/ui/form';
import { useRouteDetail } from '@/hooks/useRouteDetail';
import { privateRoutePath, privateRoutesPath } from '@/lib/routes';

/** /private/routes/[slug]/edit: the route form in edit mode (PATCH with what changed). */
export function EditRouteView({ slug }: { slug: string }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const { state, reload } = useRouteDetail(slug);
  const back = privateRoutePath(locale, slug);

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={t('form.editTitle')} backFallbackHref={privateRoutesPath(locale)} />
        <RouteNotFound
          action={
            <Link href={privateRoutesPath(locale)} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={t('form.editTitle')} backFallbackHref={back} />
        <ListErrorState title={t('detail.loadError')} onRetry={() => void reload()} />
      </div>
    );
  }
  const route = state.route;
  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('form.editTitle')} backFallbackHref={privateRoutePath(locale, route.slug)} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('form.editTitle')}</h1>
      <p className="mb-6 mt-1 text-muted-foreground">{route.title}</p>
      {route.permissions.canEdit ? (
        <RouteForm route={route} />
      ) : (
        <div className="space-y-4">
          <Alert>{t('form.notEditable')}</Alert>
          <Link href={privateRoutePath(locale, route.slug)} className={buttonClass('outline')}>
            {t('form.back')}
          </Link>
        </div>
      )}
    </div>
  );
}
