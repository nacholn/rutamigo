import { haversineKm, publicPath, type CityGroupCount, type LatLng } from '@rutamigo/config';

/**
 * The city directory of groups (docs/features/FEATURE_CITY_DIRECTORY.md):
 * /es/grupos/ciudades and /es/grupos/ciudades/{slug}.
 */

export const cityPath = (locale: string, slug: string) => publicPath(locale, 'cities', slug);

/** Towns with groups by province (A–Z by province, then town), as the API already sorts them. */
export function citiesByProvince(cities: readonly CityGroupCount[]): { province: string; cities: CityGroupCount[] }[] {
  const groups = new Map<string, CityGroupCount[]>();
  for (const city of cities) {
    const list = groups.get(city.provinceName) ?? [];
    list.push(city);
    groups.set(city.provinceName, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'es'))
    .map(([province, list]) => ({ province, cities: [...list].sort((a, b) => a.name.localeCompare(b.name, 'es')) }));
}

export const NEARBY_CITIES_KM = 40;
export const NEARBY_CITIES_MAX = 8;

/** Other towns with groups within `km` of `center`, nearest first. */
export function nearbyCities(
  center: LatLng & { id: string },
  cities: readonly CityGroupCount[],
  km = NEARBY_CITIES_KM,
  max = NEARBY_CITIES_MAX
): (CityGroupCount & { distanceKm: number })[] {
  return cities
    .filter((c) => c.id !== center.id)
    .map((c) => ({ ...c, distanceKm: Math.round(haversineKm(center, c)) }))
    .filter((c) => c.distanceKm <= km)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, max);
}
