'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';

export interface LatLng {
  lat: number;
  lng: number;
}

export const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Zoom on an exact point; on a town centre (no point) the view stays coarse. */
export const POINT_ZOOM = 16;
export const AREA_ZOOM = 12;
/** Radius of the "somewhere in town" circle, in metres. */
export const AREA_RADIUS_M = 1500;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A Leaflet map over OSM tiles with the shared options: no wheel zoom (the page keeps
 * scrolling), keyboard on, animations off with prefers-reduced-motion, attribution, label.
 * Used by LeafletMap (meeting point) and LeafletRouteMap (a route's track).
 */
export function createBaseMap(
  container: HTMLElement,
  { center, zoom, label }: { center: [number, number]; zoom: number; label: string }
): L.Map {
  const still = prefersReducedMotion();
  const map = L.map(container, {
    center,
    zoom,
    scrollWheelZoom: false,
    keyboard: true,
    zoomAnimation: !still,
    fadeAnimation: !still,
    markerZoomAnimation: !still,
    inertia: !still,
  });
  L.tileLayer(OSM_TILES, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
  map.getContainer().setAttribute('aria-label', label);
  return map;
}

/**
 * The marker: a CSS dot with design tokens (a divIcon), so there are no image paths for the
 * bundler to break (Leaflet's default icon URLs do not survive bundling).
 */
const pinIcon = () =>
  L.divIcon({
    className: '',
    html: '<span class="block size-7 rounded-full border-4 border-card bg-primary shadow-card"></span>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });

/**
 * Leaflet over OpenStreetMap tiles (loaded only on the client, through MeetupMap / the picker).
 * With `point`: a marker there. Without: a circle around `center` (the town's centroid) at a
 * coarse zoom, no marker. `onPick` makes it a picker: a click (or "Use the map centre", for
 * keyboards) sets the point. Animations are off with prefers-reduced-motion; the wheel does
 * not zoom (the page keeps scrolling); arrows and +/- work once the map has focus.
 */
export function LeafletMap({
  center,
  point,
  onPick,
  label,
  className,
}: {
  center: LatLng;
  point: LatLng | null;
  onPick?: (point: LatLng) => void;
  label: string;
  className?: string;
}) {
  const t = useTranslations('map');
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.Layer | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  // Create once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const map = createBaseMap(container, {
      center: point ? [point.lat, point.lng] : [center.lat, center.lng],
      zoom: point ? POINT_ZOOM : AREA_ZOOM,
      label,
    });
    map.on('click', (e: L.LeafletMouseEvent) => {
      const pick = pickRef.current;
      if (pick) pick({ lat: round(e.latlng.lat), lng: round(e.latlng.lng) });
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // The view follows `point` / `center` in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pointLat = point?.lat ?? null;
  const pointLng = point?.lng ?? null;
  const picking = Boolean(onPick);

  // Marker or town circle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    layerRef.current?.remove();
    if (pointLat !== null && pointLng !== null) {
      layerRef.current = L.marker([pointLat, pointLng], { icon: pinIcon(), keyboard: false, title: t('marker') }).addTo(map);
      if (!picking) map.setView([pointLat, pointLng], POINT_ZOOM, { animate: false });
    } else {
      layerRef.current = L.circle([center.lat, center.lng], {
        radius: AREA_RADIUS_M,
        className: 'stroke-primary fill-primary',
        fillOpacity: 0.15,
        weight: 2,
        interactive: false,
      }).addTo(map);
      map.setView([center.lat, center.lng], AREA_ZOOM, { animate: false });
    }
  }, [pointLat, pointLng, center.lat, center.lng, picking, t]);

  const pickCentre = () => {
    const map = mapRef.current;
    if (!map || !onPick) return;
    const c = map.getCenter();
    onPick({ lat: round(c.lat), lng: round(c.lng) });
  };

  return (
    <div className="space-y-2">
      <div ref={containerRef} className={cn('isolate z-0 h-full min-h-56 w-full rounded-xl bg-muted', className)} />
      {onPick && (
        <button
          type="button"
          onClick={pickCentre}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-secondary hover:bg-secondary-soft"
        >
          <Crosshair className="size-4" aria-hidden="true" />
          {t('useCentre')}
        </button>
      )}
    </div>
  );
}

/** 6 decimals (~10 cm) is plenty for a meeting point. */
const round = (n: number) => Math.round(n * 1e6) / 1e6;
