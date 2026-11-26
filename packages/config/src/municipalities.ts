/**
 * Locations are centralised in the `municipalities` table (INE codes + centre coordinates,
 * seeded from apps/backend/data/municipalities.csv). Every located entity stores
 * `municipality_id` instead of a free-text city. Same approach as ComuniJob.
 */

/**
 * Lowercase, accents removed, anything that is not a letter or digit collapsed to one space.
 * MUST stay identical to the copy in scripts/build-municipalities.mjs (a test checks the
 * seeded CSV `search_name` column against this function).
 */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñç]+/g, ' ')
    .trim();
}

/** INE municipality code: 5 digits (province 2 + municipality 3). */
export function isMunicipalityId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{5}$/.test(value);
}

/** INE province code: 2 digits, 01–52. */
export function isProvinceCode(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{2}$/.test(value)) return false;
  const n = Number(value);
  return n >= 1 && n <= 52;
}

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface BoundingBox {
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/**
 * Box containing every point within `radiusKm` of `center`: the indexed pre-filter
 * (`latitude BETWEEN … AND longitude BETWEEN …`) before the exact haversine check.
 */
export function boundingBox(center: LatLng, radiusKm: number): BoundingBox {
  const dLat = (radiusKm / EARTH_RADIUS_KM) * (180 / Math.PI);
  const dLng = dLat / Math.max(Math.cos(toRad(center.latitude)), 0.01);
  return {
    minLatitude: center.latitude - dLat,
    maxLatitude: center.latitude + dLat,
    minLongitude: center.longitude - dLng,
    maxLongitude: center.longitude + dLng,
  };
}
