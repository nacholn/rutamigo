import {
  GROUP_NEAR_DEFAULT_RADIUS_KM,
  GROUP_NEAR_MAX_RADIUS_KM,
  SPORT_DISCIPLINES,
  SPORT_SLUGS,
  isDisciplineOf,
  isLevel,
  isMunicipalityId,
  isProvinceCode,
  isSportSlug,
  type GroupFieldError,
  type GroupSort,
} from '@rutamigo/config';
import { fail } from './api-response';
import { MEMBERS_SORT_TAG, parseMembersCursorKey, type GroupFilters } from './groups';
import { parseCursorParams, type CursorParams } from './pagination';
import { getMunicipality, municipalitiesNear } from './municipalities';
import { MAX_NAME_QUERY_LENGTH } from './users';
import { isUuid } from './validation';

/** Responses shared by the group routes (private, public and webadmin). */

export const groupNotFound = () => fail('Group not found', 404, { reason: 'group_not_found' });
export const invalidGroupId = () => fail('Invalid group id', 400, { field: 'id' });
export const invalidGroupField = (error: GroupFieldError) =>
  fail('Invalid group data', 400, {
    field: error.field,
    code: error.code,
    ...(error.index === undefined ? {} : { index: error.index }),
  });

/** Lower-cased UUID from a route param, or null. */
export const readId = (value: unknown): string | null => (isUuid(value) ? value.toLowerCase() : null);

/** `sort` of the group lists: name (default) or members; null when the value is unknown (400). */
export function parseGroupSort(params: URLSearchParams): GroupSort | null {
  const raw = params.get('sort') || 'name';
  return raw === 'name' || raw === 'members' ? raw : null;
}

/**
 * `limit` / `cursor` for a group list with `sort`. A cursor made for the other sort (the tag
 * does not match) or a members cursor whose key is not `<count>:<name>` → null (400 cursor).
 */
export function parseGroupPage(params: URLSearchParams, sort: GroupSort): CursorParams | null {
  const page = parseCursorParams(params, { kind: 'text', sort: sort === 'members' ? MEMBERS_SORT_TAG : undefined });
  if (!page) return null;
  if (sort === 'members' && page.cursor && !parseMembersCursorKey(page.cursor.k)) return null;
  return page;
}

/** Enough to cover every town within GROUP_NEAR_MAX_RADIUS_KM. */
const NEAR_TOWNS_LIMIT = 10000;

export type FiltersResult =
  | { ok: true; filters: GroupFilters }
  | { ok: false; field: string };

/**
 * Group search filters from the query string: q, sport, discipline, level, municipalityId,
 * provinceCode, near (municipalityId) + radiusKm, and (private only) mine=true.
 * `discipline` without `sport` must belong to at least one sport.
 */
export async function parseGroupFilters(
  params: URLSearchParams,
  { allowMine }: { allowMine: boolean }
): Promise<FiltersResult> {
  const bad = (field: string) => ({ ok: false, field }) as const;
  const get = (k: string) => params.get(k) || null;

  const q = get('q');
  if (q !== null && q.length > MAX_NAME_QUERY_LENGTH) return bad('q');
  const sport = get('sport');
  if (sport !== null && !isSportSlug(sport)) return bad('sport');
  const discipline = get('discipline');
  if (discipline !== null) {
    const valid = sport
      ? isDisciplineOf(sport, discipline)
      : SPORT_SLUGS.some((s) => (SPORT_DISCIPLINES[s] as readonly string[]).includes(discipline));
    if (!valid) return bad('discipline');
  }
  const level = get('level');
  if (level !== null && !isLevel(level)) return bad('level');
  const municipalityId = get('municipalityId');
  if (municipalityId !== null && !isMunicipalityId(municipalityId)) return bad('municipalityId');
  const provinceCode = get('provinceCode');
  if (provinceCode !== null && !isProvinceCode(provinceCode)) return bad('provinceCode');

  let mine = false;
  const rawMine = get('mine');
  if (rawMine !== null) {
    if (!allowMine || (rawMine !== 'true' && rawMine !== 'false')) return bad('mine');
    mine = rawMine === 'true';
  }

  let near: Map<string, number> | null = null;
  const nearId = get('near');
  const rawRadius = get('radiusKm');
  if (rawRadius !== null && nearId === null) return bad('near');
  if (nearId !== null) {
    if (!isMunicipalityId(nearId)) return bad('near');
    const radius = rawRadius === null ? GROUP_NEAR_DEFAULT_RADIUS_KM : Number(rawRadius);
    if (!Number.isFinite(radius) || radius <= 0 || radius > GROUP_NEAR_MAX_RADIUS_KM) return bad('radiusKm');
    const center = await getMunicipality(nearId);
    if (!center) return bad('near');
    const towns = await municipalitiesNear(center, radius, NEAR_TOWNS_LIMIT);
    near = new Map(towns.map((t) => [t.id, t.distanceKm]));
  }

  return {
    ok: true,
    filters: {
      q,
      sport: sport as GroupFilters['sport'],
      discipline,
      level: level as GroupFilters['level'],
      municipalityId,
      provinceCode,
      near,
      mine,
    },
  };
}
