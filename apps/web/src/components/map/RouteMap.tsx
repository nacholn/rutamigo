'use client';

import dynamic from 'next/dynamic';
import type { RouteBoundingBox, RoutePolyline } from '@rutamigo/config';
import type { LatLng } from './LeafletMap';
import { LazyMapRegion, MapPlaceholder } from './MeetupMap';

/** Leaflet only in the browser and only when needed (its own chunk, never during SSR). */
const LazyLeafletRouteMap = dynamic(() => import('./LeafletRouteMap').then((m) => m.LeafletRouteMap), {
  ssr: false,
  loading: () => <MapPlaceholder busy />,
});

export interface RouteMapData {
  polyline: RoutePolyline | null;
  bbox: RouteBoundingBox | null;
  startLatitude: number | null;
  startLongitude: number | null;
  endLatitude: number | null;
  endLongitude: number | null;
}

const point = (lat: number | null, lng: number | null): LatLng | null => (lat !== null && lng !== null ? { lat, lng } : null);

/**
 * A route's interactive map (detail pages, meetups with a route): the track with start and
 * finish, fitted to its bbox. Lazy like MeetupMap: Leaflet loads when the box nears the
 * viewport or on "Show map".
 */
export function RouteMap({ route, fallback, label }: { route: RouteMapData; fallback?: LatLng | null; label: string }) {
  return (
    <LazyMapRegion label={label}>
      {() => (
        <LazyLeafletRouteMap
          polyline={route.polyline}
          bbox={route.bbox}
          start={point(route.startLatitude, route.startLongitude)}
          end={point(route.endLatitude, route.endLongitude)}
          fallback={fallback ?? null}
          label={label}
          className="h-56 sm:h-72"
        />
      )}
    </LazyMapRegion>
  );
}
