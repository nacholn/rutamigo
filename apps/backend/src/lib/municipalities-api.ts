import { isMunicipalityId, isMunicipalitySlug, isProvinceCode } from '@rutamigo/config';
import { fail, ok } from './api-response';
import { parsePagination } from './pagination';
import { getMunicipality, getMunicipalityBySlug, municipalitiesNear, searchMunicipalities } from './municipalities';

const MAX_RADIUS_KM = 100;

/**
 * Shared by GET /api/public/municipalities and GET /api/webadmin/municipalities:
 *   ?id=36019                         → that municipality (array of 0 or 1)
 *   ?slug=vigo                        → that municipality with its slug (array of 0 or 1)
 *   ?search=vigo[&province=36]        → name search, accent-insensitive (2+ chars, up to 20)
 *   ?lat=42.23&lng=-8.72[&radius=25]  → nearest municipalities within radius km (max 100)
 */
export async function handleMunicipalitiesQuery(params: URLSearchParams) {
  const id = params.get('id');
  if (id !== null) {
    if (!isMunicipalityId(id)) return fail('Invalid municipality', 400, { field: 'id' });
    const municipality = await getMunicipality(id);
    return ok(municipality ? [municipality] : []);
  }

  const slug = params.get('slug');
  if (slug !== null) {
    if (!isMunicipalitySlug(slug)) return fail('Invalid municipality', 400, { field: 'slug' });
    const municipality = await getMunicipalityBySlug(slug);
    return ok(municipality ? [municipality] : []);
  }

  const { limit } = parsePagination(params, { defaultLimit: 10, maxLimit: 20 });

  if (params.has('lat') || params.has('lng')) {
    const latitude = Number(params.get('lat'));
    const longitude = Number(params.get('lng'));
    const radius = params.has('radius') ? Number(params.get('radius')) : 25;
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) {
      return fail('Invalid latitude', 400, { field: 'lat' });
    }
    if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      return fail('Invalid longitude', 400, { field: 'lng' });
    }
    if (!Number.isFinite(radius) || radius <= 0 || radius > MAX_RADIUS_KM) {
      return fail(`Radius must be between 0 and ${MAX_RADIUS_KM} km`, 400, { field: 'radius' });
    }
    return ok(await municipalitiesNear({ latitude, longitude }, radius, limit));
  }

  const search = (params.get('search') ?? '').slice(0, 80);
  if (search.trim().length < 2) {
    return fail('Type at least 2 characters', 400, { field: 'search' });
  }
  const province = params.get('province');
  if (province !== null && !isProvinceCode(province)) {
    return fail('Invalid province', 400, { field: 'province' });
  }
  return ok(await searchMunicipalities(search, limit, province ?? undefined));
}
