'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useTranslations } from 'next-intl';
import type { RouteBoundingBox, RoutePolyline } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { AREA_ZOOM, POINT_ZOOM, createBaseMap, type LatLng } from './LeafletMap';

/** Padding around the track when fitting it (px). */
export const ROUTE_FIT_PADDING: [number, number] = [24, 24];

/** Start (Trail green) and finish (Berry) dots, design tokens through classes (no image URLs). */
const endIcon = (kind: 'start' | 'finish') =>
  L.divIcon({
    className: '',
    html:
      kind === 'start'
        ? '<span class="block size-6 rounded-full border-4 border-card bg-sport-trail shadow-card"></span>'
        : '<span class="block size-6 rounded-full border-4 border-card bg-berry shadow-card"></span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });

/** The bounds to show: the bbox when there is one, else the polyline's extent. */
export function routeBounds(bbox: RouteBoundingBox | null, polyline: RoutePolyline | null): [[number, number], [number, number]] | null {
  if (bbox) return [[bbox.minLatitude, bbox.minLongitude], [bbox.maxLatitude, bbox.maxLongitude]];
  if (!polyline?.length) return null;
  let [minLat, minLng] = polyline[0]!;
  let [maxLat, maxLng] = polyline[0]!;
  for (const [lat, lng] of polyline) {
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
  }
  return [[minLat, minLng], [maxLat, maxLng]];
}

/**
 * A route on Leaflet / OSM: the simplified track (Primary over a soft halo), start and finish
 * dots (one when circular) and the view fitted to the bbox. Without a track (manual route) it
 * shows the start point or the town centre.
 */
export function LeafletRouteMap({
  polyline,
  bbox,
  start,
  end,
  fallback,
  label,
  className,
}: {
  polyline: RoutePolyline | null;
  bbox: RouteBoundingBox | null;
  start: LatLng | null;
  end: LatLng | null;
  /** Where to centre without track nor start (the town). */
  fallback: LatLng | null;
  label: string;
  className?: string;
}) {
  const t = useTranslations('routes.map');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const centre = start ?? fallback ?? { lat: 40.4168, lng: -3.7038 };
    const map = createBaseMap(container, {
      center: [centre.lat, centre.lng],
      zoom: start ? POINT_ZOOM - 2 : AREA_ZOOM,
      label,
    });
    if (polyline && polyline.length > 1) {
      L.polyline(polyline, { className: 'stroke-card', weight: 8, opacity: 0.9, interactive: false }).addTo(map);
      L.polyline(polyline, { className: 'stroke-primary', weight: 4, opacity: 1, interactive: false }).addTo(map);
    }
    if (start) L.marker([start.lat, start.lng], { icon: endIcon('start'), keyboard: false, title: t('start') }).addTo(map);
    const circular = start && end && Math.abs(start.lat - end.lat) < 1e-4 && Math.abs(start.lng - end.lng) < 1e-4;
    if (end && !circular) L.marker([end.lat, end.lng], { icon: endIcon('finish'), keyboard: false, title: t('finish') }).addTo(map);
    const bounds = routeBounds(bbox, polyline);
    if (bounds) map.fitBounds(bounds, { padding: ROUTE_FIT_PADDING, animate: false });
    return () => {
      map.remove();
    };
    // Route data does not change while the page is open; a new route remounts (key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={containerRef} className={cn('isolate z-0 h-full min-h-56 w-full rounded-xl bg-muted', className)} />;
}
