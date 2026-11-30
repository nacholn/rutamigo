'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupRouteRef, PublicRouteDetail, RouteDetail } from '@rutamigo/config';
import { RouteMap } from '@/components/map/RouteMap';
import { MeetupSection } from '@/components/meetups/MeetupStates';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { privateApi, publicApi } from '@/lib/api';
import { privateRoutePath, publicRoutePath } from '@/lib/routes';
import { RouteCard } from './RouteCard';

/**
 * The route of a meetup: its card (link to the route page) and the track on the map. The meetup
 * only carries { id, slug, title }; the rest is fetched (private or public tier). If the route
 * cannot be read, the link with its title stays.
 */
export function MeetupRouteSection({ route, tier = 'private' }: { route: MeetupRouteRef; tier?: 'private' | 'public' }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const [detail, setDetail] = useState<RouteDetail | PublicRouteDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const href = tier === 'public' ? publicRoutePath(locale, route.slug) : privateRoutePath(locale, route.slug);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const request =
      tier === 'public'
        ? publicApi<PublicRouteDetail>(`/api/public/routes/${encodeURIComponent(route.slug)}`)
        : privateApi<RouteDetail>(`/api/private/routes/${encodeURIComponent(route.id)}`);
    void request.then((res) => {
      if (cancelled) return;
      setLoading(false);
      setDetail(res.ok ? res.data : null);
    });
    return () => {
      cancelled = true;
    };
  }, [route.id, route.slug, tier]);

  return (
    <MeetupSection title={t('meetup.sectionTitle')} id="meetup-route">
      {loading ? (
        <ListSkeleton count={1} />
      ) : detail ? (
        <div className="space-y-4">
          <RouteCard route={detail} href={href} />
          {(detail.polyline?.length || (detail.startLatitude !== null && detail.startLongitude !== null)) && (
            <RouteMap route={detail} label={t('map.label', { title: detail.title })} />
          )}
        </div>
      ) : (
        <Link href={href} className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-1 font-bold hover:bg-muted">
          {route.title}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </MeetupSection>
  );
}
