import {
  DEFAULT_MEETUP_TIMEZONE,
  GROUP_NEAR_DEFAULT_RADIUS_KM,
  GROUP_NEAR_MAX_RADIUS_KM,
  SPORT_DISCIPLINES,
  SPORT_SLUGS,
  isDisciplineOf,
  isLevel,
  isMunicipalityId,
  isProvinceCode,
  isSportSlug,
  isValidTimeZone,
  localDateTimeToInstant,
} from '@rutamigo/config';
import { fail } from './api-response';
import type { MeetupFilters } from './meetups';
import { getMunicipality, municipalitiesNear } from './municipalities';
import { isUuid } from './validation';

/** Responses and query parsing shared by the meetup routes (private and public). */

export const invalidMeetupId = () => fail('Invalid meetup id', 400, { field: 'id' });

/** Lower-cased UUID from a route param, or null. */
export const readUuid = (value: unknown): string | null => (isUuid(value) ? value.toLowerCase() : null);

/** Enough to cover every town within GROUP_NEAR_MAX_RADIUS_KM. */
const NEAR_TOWNS_LIMIT = 10000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * `from` / `to`: an ISO instant, or a day (YYYY-MM-DD) in `timezone` (default Europe/Madrid).
 * A day as `to` is inclusive (up to the next midnight).
 */
function parseBound(value: string, timezone: string, end: boolean): Date | null {
  if (INSTANT_RE.test(value)) {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : new Date(t);
  }
  if (!DAY_RE.test(value)) return null;
  const start = localDateTimeToInstant(value, '00:00', timezone);
  if (!start || !end) return start;
  const [y, m, d] = value.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return localDateTimeToInstant(next, '00:00', timezone);
}

/** Flags that only exist in the private tier (400 in the public one). */
const PRIVATE_FLAGS = ['going', 'organized', 'includeCancelled', 'myGroups', 'excludeGoing'];

export type MeetupFiltersResult = { ok: true; filters: MeetupFilters } | { ok: false; field: string };

/**
 * Query string → filters: sport, discipline, level, groupId, municipalityId, provinceCode,
 * near (municipality) + radiusKm, from, to (+ timezone for day bounds), past=true, and in the
 * private tier going=true, organized=true, includeCancelled=true (only with organized),
 * myGroups=true (upcoming meetups of my active groups; not with past / includeCancelled) and
 * excludeGoing=true (leave out the ones I am signed up or waitlisted for; not with going).
 */
export async function parseMeetupFilters(
  params: URLSearchParams,
  { tier }: { tier: 'private' | 'public' }
): Promise<MeetupFiltersResult> {
  const bad = (field: string) => ({ ok: false, field }) as const;
  const get = (k: string) => params.get(k) || null;
  const flag = (k: string): boolean | null => {
    const v = get(k);
    if (v === null) return false;
    if (tier === 'public' && PRIVATE_FLAGS.includes(k)) return null;
    return v === 'true' ? true : v === 'false' ? false : null;
  };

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
  const groupId = get('groupId');
  if (groupId !== null && !isUuid(groupId)) return bad('groupId');
  const municipalityId = get('municipalityId');
  if (municipalityId !== null && !isMunicipalityId(municipalityId)) return bad('municipalityId');
  const provinceCode = get('provinceCode');
  if (provinceCode !== null && !isProvinceCode(provinceCode)) return bad('provinceCode');

  const timezone = get('timezone') ?? DEFAULT_MEETUP_TIMEZONE;
  if (!isValidTimeZone(timezone)) return bad('timezone');
  const rawFrom = get('from');
  const rawTo = get('to');
  const from = rawFrom === null ? null : parseBound(rawFrom, timezone, false);
  if (rawFrom !== null && !from) return bad('from');
  const to = rawTo === null ? null : parseBound(rawTo, timezone, true);
  if (rawTo !== null && !to) return bad('to');
  if (from && to && from.getTime() >= to.getTime()) return bad('to');

  const flags: Record<'past' | 'going' | 'organized' | 'includeCancelled' | 'myGroups' | 'excludeGoing', boolean> = {
    past: false,
    going: false,
    organized: false,
    includeCancelled: false,
    myGroups: false,
    excludeGoing: false,
  };
  for (const key of Object.keys(flags) as (keyof typeof flags)[]) {
    const value = flag(key);
    if (value === null) return bad(key);
    flags[key] = value;
  }
  if (flags.past && (from || to)) return bad('past');
  if (flags.includeCancelled && !flags.organized) return bad('includeCancelled');
  if (flags.myGroups && (flags.past || flags.includeCancelled)) return bad('myGroups');
  if (flags.excludeGoing && flags.going) return bad('excludeGoing');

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
      sport: sport as MeetupFilters['sport'],
      discipline,
      level: level as MeetupFilters['level'],
      groupId: groupId?.toLowerCase() ?? null,
      municipalityId,
      provinceCode,
      near,
      from,
      to,
      ...flags,
    },
  };
}
