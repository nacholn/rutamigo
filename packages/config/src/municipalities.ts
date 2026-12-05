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

// ── Slugs (city pages: /es/grupos/ciudades/{slug}) ───────────────────────────────

/**
 * URL slug of a town name: `normalizeSearch` with ñ → n, ç → c and spaces → `-`
 * («San Sebastián de los Reyes» → «san-sebastian-de-los-reyes»).
 * MUST stay identical to the copy in migration `municipality-slug` (a test checks it).
 */
export function slugifyMunicipality(name: string): string {
  return normalizeSearch(name).replace(/ñ/g, 'n').replace(/ç/g, 'c').replace(/ /g, '-');
}

/**
 * Suffix that tells apart towns with the same name: the province, in Spanish when the official
 * name is bilingual («Araba/Álava» → «alava», «A Coruña» → «a-coruna»). Cieza (Murcia) →
 * «cieza-murcia».
 */
export function provinceSlug(provinceName: string): string {
  const parts = provinceName.split('/');
  return slugifyMunicipality(parts[parts.length - 1]);
}

export function isMunicipalitySlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/** GET /api/public/groups/cities — one town with active public groups. */
export interface CityGroupCount {
  id: string;
  slug: string;
  name: string;
  provinceCode: string;
  provinceName: string;
  latitude: number;
  longitude: number;
  groupCount: number;
}

/** GET /api/public/municipalities?slug= — a town and its slug (the city page). */
export interface MunicipalityBySlug {
  id: string;
  slug: string;
  name: string;
  provinceCode: string;
  provinceName: string;
  latitude: number;
  longitude: number;
}
