'use client';

import { useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { Map as MapIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useInView } from '@/hooks/useInView';
import type { LatLng } from './LeafletMap';

/** Leaflet only in the browser and only when needed (its own chunk, never during SSR). */
export const LazyLeafletMap = dynamic(() => import('./LeafletMap').then((m) => m.LeafletMap), {
  ssr: false,
  loading: () => <MapPlaceholder busy />,
});

/** Grey box with the map's place kept (no layout shift), or the "Show map" fallback. */
export function MapPlaceholder({ busy = false, onShow }: { busy?: boolean; onShow?: () => void }) {
  const t = useTranslations('map');
  return (
    <div
      className="flex h-full min-h-56 w-full items-center justify-center rounded-xl bg-muted text-muted-foreground"
      role={busy ? 'status' : undefined}
      aria-busy={busy || undefined}
      data-testid="map-placeholder"
    >
      {onShow ? (
        <button type="button" onClick={onShow} className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-bold text-primary hover:bg-primary-soft">
          <MapIcon className="size-5" aria-hidden="true" />
          {t('show')}
        </button>
      ) : (
        <>
          <MapIcon className="size-6" aria-hidden="true" />
          <span className="sr-only">{t('loading')}</span>
        </>
      )}
    </div>
  );
}

/**
 * The meetup's map on its detail page: the exact meeting point when there are coordinates, or
 * the town's centroid with a coarse circle and no marker. Leaflet is fetched only once the box
 * scrolls near the viewport (useInView) or when "Show map" is pressed (no IntersectionObserver).
 */
export function MeetupMap({ point, centroid, label }: { point: LatLng | null; centroid: LatLng; label: string }) {
  return (
    <LazyMapRegion label={label}>
      {() => <LazyLeafletMap center={centroid} point={point} label={label} className="h-56 sm:h-72" />}
    </LazyMapRegion>
  );
}

/**
 * The box every lazy map lives in: a labelled region that keeps its height, renders `children`
 * (the dynamic Leaflet component) once it scrolls near the viewport, or "Show map" without
 * IntersectionObserver. Shared by MeetupMap and RouteMap.
 */
export function LazyMapRegion({ label, children }: { label: string; children: () => ReactNode }) {
  const [ref, inView] = useInView<HTMLDivElement>({ once: true, rootMargin: '200px 0px' });
  const [forced, setForced] = useState(false);
  const show = inView || forced;
  return (
    <div ref={ref} role="region" aria-label={label} className="h-56 w-full overflow-hidden rounded-xl sm:h-72">
      {show ? children() : <MapPlaceholder onShow={() => setForced(true)} />}
    </div>
  );
}
