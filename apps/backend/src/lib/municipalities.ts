import {
  boundingBox,
  haversineKm,
  normalizeSearch,
  type CityGroupCount,
  type LatLng,
  type Municipality,
  type MunicipalityBySlug,
} from '@rutamigo/config';
import { query } from './db';

/**
 * The centralised location table (INE). Every located entity references municipalities(id);
 * this module is the only place that reads it.
 */

interface MunicipalityRow {
  id: string;
  name: string;
  province_code: string;
  province_name: string;
  latitude: string | number;
  longitude: string | number;
}

export const MUNICIPALITY_COLUMNS = 'id, name, province_code, province_name, latitude, longitude';

export function toMunicipality(row: MunicipalityRow): Municipality {
  return {
    id: row.id,
    name: row.name,
    provinceCode: row.province_code,
    provinceName: row.province_name,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
  };
}

/**
 * Municipalities whose name contains the text (accent- and case-insensitive). Exact matches
 * first, then names that start with it, then names with a word that starts with it ("rozas" →
 * "Las Rozas" before "Brozas"), then the rest; shorter names before longer ones.
 * `normalizeSearch` leaves only [a-z0-9ñç ], so the text can never carry LIKE wildcards.
 */
export async function searchMunicipalities(
  text: string,
  limit: number,
  provinceCode?: string
): Promise<Municipality[]> {
  const q = normalizeSearch(text);
  if (q.length < 2) return [];
  const result = await query<MunicipalityRow>(
    `SELECT ${MUNICIPALITY_COLUMNS}
     FROM municipalities
     WHERE search_name LIKE $2
       AND ($5::char(2) IS NULL OR province_code = $5)
     ORDER BY (search_name = $1) DESC,
              (search_name LIKE $3) DESC,
              (search_name LIKE '% ' || $3) DESC,
              length(name), name
     LIMIT $4`,
    [q, `%${q}%`, `${q}%`, limit, provinceCode ?? null]
  );
  return result.rows.map(toMunicipality);
}

export async function getMunicipality(id: string): Promise<Municipality | null> {
  const result = await query<MunicipalityRow>(
    `SELECT ${MUNICIPALITY_COLUMNS} FROM municipalities WHERE id = $1`,
    [id]
  );
  return result.rows[0] ? toMunicipality(result.rows[0]) : null;
}

/**
 * Municipalities within `radiusKm` of a point, nearest first. The bounding box uses the
 * (latitude, longitude) index; the exact distance is then checked in JS (few rows).
 */
export async function municipalitiesNear(
  center: LatLng,
  radiusKm: number,
  limit: number
): Promise<(Municipality & { distanceKm: number })[]> {
  const box = boundingBox(center, radiusKm);
  const result = await query<MunicipalityRow>(
    `SELECT ${MUNICIPALITY_COLUMNS}
     FROM municipalities
     WHERE latitude BETWEEN $1 AND $2 AND longitude BETWEEN $3 AND $4`,
    [box.minLatitude, box.maxLatitude, box.minLongitude, box.maxLongitude]
  );
  return result.rows
    .map(toMunicipality)
    .map((m) => ({ ...m, distanceKm: Math.round(haversineKm(center, m) * 10) / 10 }))
    .filter((m) => m.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

/**
 * The municipality whose centre is nearest to a point (e.g. the start of a GPX), within
 * `maxKm`; null when none is (abroad, at sea). Bounding box on the (latitude, longitude) index
 * first, exact haversine in JS. Centres, not boundaries: near a border the answer can be the
 * neighbour town, which is why the route form lets the owner change it.
 */
export async function nearestMunicipality(
  latitude: number,
  longitude: number,
  maxKm: number
): Promise<(Municipality & { distanceKm: number }) | null> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const nearest = await municipalitiesNear({ latitude, longitude }, maxKm, 1);
  return nearest[0] ?? null;
}

// ── Slugs and the city directory (docs/features/FEATURE_CITY_DIRECTORY.md) ─────────────

/** A town by its URL slug (/es/grupos/ciudades/{slug}); null when unknown. */
export async function getMunicipalityBySlug(slug: string): Promise<MunicipalityBySlug | null> {
  const result = await query<MunicipalityRow & { slug: string }>(
    `SELECT ${MUNICIPALITY_COLUMNS}, slug FROM municipalities WHERE slug = $1`,
    [slug]
  );
  const row = result.rows[0];
  return row ? { ...toMunicipality(row), slug: row.slug } : null;
}

/**
 * Towns with at least one active public group and how many (same visibility as the public
 * group list), by province then name. A few hundred rows at most: no paging.
 */
export async function listCitiesWithGroups(): Promise<CityGroupCount[]> {
  const result = await query<{
    id: string;
    slug: string;
    name: string;
    province_code: string;
    province_name: string;
    latitude: string | number;
    longitude: string | number;
    group_count: string | number;
  }>(
    `SELECT m.id, m.slug, m.name, m.province_code, m.province_name, m.latitude, m.longitude,
            count(*) AS group_count
     FROM groups g
     JOIN municipalities m ON m.id = g.municipality_id
     WHERE g.is_active AND g.visibility = 'public'
     GROUP BY m.id
     ORDER BY m.province_name, m.name`
  );
  return result.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    provinceCode: r.province_code,
    provinceName: r.province_name,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    groupCount: Number(r.group_count),
  }));
}
