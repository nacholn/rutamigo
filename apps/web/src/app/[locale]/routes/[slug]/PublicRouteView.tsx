'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Compass, Download } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { PublicRouteDetail } from '@rutamigo/config';
import { PhotoGrid } from '@/components/images/PhotoGrid';
import { RouteMap } from '@/components/map/RouteMap';
import { MeetupPageSkeleton, MeetupSection } from '@/components/meetups/MeetupStates';
import { PublicRouteCta } from '@/components/routes/PublicRouteCta';
import { RouteEstimates, RouteHero, RouteStatGrid } from '@/components/routes/RouteInfo';
import { RouteNotFound } from '@/components/routes/RouteNotFound';
import { ListErrorState } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { publicApi } from '@/lib/api';

type State = { status: 'loading' } | { status: 'notFound' } | { status: 'error' } | { status: 'ready'; route: PublicRouteDetail };

/** A published route (GET /api/public/routes/:slug) with the "Open in Rutamigo" call to action. */
export function PublicRouteView({ slug }: { slug: string }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await publicApi<PublicRouteDetail>(`/api/public/routes/${encodeURIComponent(slug)}`);
    if (id !== requestId.current) return;
    if (res.ok) setState({ status: 'ready', route: res.data });
    else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
    else setState({ status: 'error' });
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const listHref = `/${locale}/routes`;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={listHref} className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm font-bold text-primary hover:bg-primary-soft">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('public.allRoutes')}
      </Link>
      {state.status === 'loading' ? (
        <MeetupPageSkeleton />
      ) : state.status === 'notFound' ? (
        <RouteNotFound
          action={
            <Link href={listHref} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      ) : state.status === 'error' ? (
        <ListErrorState title={t('detail.loadError')} onRetry={() => void load()} />
      ) : (
        <>
          <RouteHero route={state.route}>
            {state.route.creatorName && <p className="text-sm text-muted-foreground">{t('public.by', { name: state.route.creatorName })}</p>}
          </RouteHero>
          <RouteMap route={state.route} label={t('map.label', { title: state.route.title })} />
          <RouteStatGrid route={state.route} />
          <MeetupSection title={t('estimates.title')}>
            <RouteEstimates sports={state.route.sports} />
          </MeetupSection>
          {state.route.description && (
            <MeetupSection title={t('detail.description')}>
              <p className="whitespace-pre-wrap break-words">{state.route.description}</p>
            </MeetupSection>
          )}
          {state.route.gpxUrl && (
            <a href={state.route.gpxUrl} download={state.route.gpxOriginalName ?? true} className={buttonClass('outline', 'h-11 px-4 text-sm')}>
              <Download aria-hidden="true" />
              {t('detail.download')}
            </a>
          )}
          {state.route.images.length > 0 && (
            <MeetupSection title={t('photos.titleCount', { count: state.route.images.length })}>
              <PhotoGrid images={state.route.images} label={t('photos.label')} />
            </MeetupSection>
          )}
          <PublicRouteCta slug={state.route.slug} />
        </>
      )}
    </div>
  );
}
