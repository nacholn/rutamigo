import { VISIBILITIES, type Visibility } from './constants';
import {
  DEFAULT_MEETUP_TIMEZONE,
  MEETUP_CANCEL_REASON_MAX_LENGTH,
  MEETUP_CANCEL_REASON_MIN_LENGTH,
  MEETUP_COMMENT_MAX_LENGTH,
  MEETUP_DESCRIPTION_MAX_LENGTH,
  MEETUP_GUEST_NAME_MAX_LENGTH,
  MEETUP_MAX_DAYS_AHEAD,
  MEETUP_MAX_DISTANCE_KM,
  MEETUP_MAX_ELEVATION_GAIN_M,
  MEETUP_MAX_ESTIMATED_MINUTES,
  MEETUP_MEETING_POINT_MAX_LENGTH,
  MEETUP_TITLE_MAX_LENGTH,
  MEETUP_TITLE_MIN_LENGTH,
  MEETUP_URL_MAX_LENGTH,
  isValidTimeZone,
  parseMaxMeetupParticipants,
} from './meetups';
import { isMunicipalityId, normalizeSearch } from './municipalities';
import { parseSportAttributes, type SportAttributes } from './sport-attributes';
import {
  SPORT_PRIMARY_METRIC,
  hasPace,
  isDisciplineOf,
  isLevel,
  isSportSlug,
  isValidPaceFor,
  speedKmhToPace,
  type DisciplineSlug,
  type Level,
  type SportSlug,
} from './sports';

/**
 * Validation of a meetup (create wizard and edit form). Pure: the web runs it before sending
 * and the backend runs it again (plus the checks that need the database: town, group, route,
 * capacity). Error codes are stable strings the apps translate.
 */

export type MeetupField =
  | 'sport'
  | 'discipline'
  | 'groupId'
  | 'routeId'
  | 'title'
  | 'description'
  | 'startsAt'
  | 'timezone'
  | 'municipalityId'
  | 'meetingPointName'
  | 'meetingLatitude'
  | 'meetingLongitude'
  | 'distanceKm'
  | 'elevationGainM'
  | 'estimatedMinutes'
  | 'level'
  | 'paceMinSecPerKm'
  | 'paceMaxSecPerKm'
  | 'attributes'
  | 'maxParticipants'
  | 'visibility'
  | 'instagramUrl'
  | 'facebookUrl'
  | 'stravaUrl'
  | 'reason'
  | 'content'
  | 'name';

export type MeetupErrorCode =
  | 'required'
  | 'invalid'
  | 'too_short'
  | 'too_long'
  | 'too_many'
  /** startsAt in the past. */
  | 'past'
  /** startsAt more than MEETUP_MAX_DAYS_AHEAD ahead. */
  | 'too_far'
  /** discipline of another sport. */
  | 'mismatch'
  /** pace outside PACE_BOUNDS of the sport. */
  | 'out_of_range'
  /** pace min > max. */
  | 'range'
  /** pace for a duration sport (trekking). */
  | 'not_applicable'
  /** Backend only: sport / group cannot change after creation. */
  | 'immutable'
  /** Backend only: the group does not practise this sport. */
  | 'not_in_group'
  /** Backend only: a private meetup needs a group / a private group's meetups are private. */
  | 'group_required'
  | 'group_private'
  /** Backend only: capacity below the seats already taken (detail carries `occupied`). */
  | 'below_occupied'
  /** Backend only: town / route / group that does not exist. */
  | 'not_found';

export interface MeetupFieldError {
  field: MeetupField;
  code: MeetupErrorCode;
}

export type MeetupParseResult<T> = { ok: true; value: T } | ({ ok: false } & MeetupFieldError);

const invalid = (field: MeetupField, code: MeetupErrorCode) => ({ ok: false, field, code }) as const;

/** What has to be filled in per sport besides the common fields (sport, title, date, town). */
export const MEETUP_REQUIRED_FIELDS: Record<SportSlug, readonly MeetupField[]> = {
  running: ['distanceKm'],
  trail: ['distanceKm', 'elevationGainM'],
  trekking: ['distanceKm', 'estimatedMinutes'],
  cycling: ['distanceKm'],
};

/** Validated meetup, as the backend stores it. Pace is always s/km. */
export interface MeetupPayload {
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  groupId: string | null;
  routeId: string | null;
  title: string;
  description: string | null;
  /** ISO instant (UTC). */
  startsAt: string;
  timezone: string;
  municipalityId: string;
  meetingPointName: string | null;
  meetingLatitude: number | null;
  meetingLongitude: number | null;
  distanceKm: number | null;
  elevationGainM: number | null;
  estimatedMinutes: number | null;
  level: Level | null;
  paceMinSecPerKm: number | null;
  paceMaxSecPerKm: number | null;
  attributes: SportAttributes;
  /** null = not sent (the backend uses the group's cap). */
  maxParticipants: number | null;
  /** null = not sent (the backend decides from the group). */
  visibility: Visibility | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  stravaUrl: string | null;
}

/** Keys of the request body parseMeetupPayload reads (anything else is ignored). */
export const MEETUP_PAYLOAD_KEYS = [
  'sport',
  'discipline',
  'groupId',
  'routeId',
  'title',
  'description',
  'startsAt',
  'timezone',
  'municipalityId',
  'meetingPointName',
  'meetingLatitude',
  'meetingLongitude',
  'distanceKm',
  'elevationGainM',
  'estimatedMinutes',
  'level',
  'paceMinSecPerKm',
  'paceMaxSecPerKm',
  'speedMinKmh',
  'speedMaxKmh',
  'attributes',
  'maxParticipants',
  'visibility',
  'instagramUrl',
  'facebookUrl',
  'stravaUrl',
] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** ISO 8601 with an explicit offset (or Z): a bare "2026-12-05T09:30" has no zone and is refused. */
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';

/** "a" → number | null; strings with a number are accepted (form inputs). */
function toNumber(value: unknown): number | null | undefined {
  if (isEmpty(value)) return null;
  const n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

function optionalText(field: MeetupField, value: unknown, max: number): MeetupParseResult<string | null> {
  if (isEmpty(value)) return { ok: true, value: null };
  if (typeof value !== 'string') return invalid(field, 'invalid');
  const text = value.trim();
  if (text.length > max) return invalid(field, 'too_long');
  return { ok: true, value: text || null };
}

function optionalUrl(field: MeetupField, value: unknown): MeetupParseResult<string | null> {
  const text = optionalText(field, value, MEETUP_URL_MAX_LENGTH);
  if (!text.ok || text.value === null) return text;
  try {
    const url = new URL(text.value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return invalid(field, 'invalid');
  } catch {
    return invalid(field, 'invalid');
  }
  return text;
}

function optionalUuid(field: MeetupField, value: unknown): MeetupParseResult<string | null> {
  if (isEmpty(value)) return { ok: true, value: null };
  return typeof value === 'string' && UUID_RE.test(value)
    ? { ok: true, value: value.toLowerCase() }
    : invalid(field, 'invalid');
}

function optionalInteger(field: MeetupField, value: unknown, min: number, max: number): MeetupParseResult<number | null> {
  const n = toNumber(value);
  if (n === null) return { ok: true, value: null };
  if (n === undefined || !Number.isInteger(n) || n < min) return invalid(field, 'invalid');
  if (n > max) return invalid(field, 'too_many');
  return { ok: true, value: n };
}

/** Trimmed, inner whitespace collapsed, MEETUP_TITLE_MIN..MAX characters. */
export function parseMeetupTitle(value: unknown): MeetupParseResult<string> {
  if (typeof value !== 'string') return invalid('title', 'required');
  const title = value.trim().replace(/\s+/g, ' ');
  if (!title) return invalid('title', 'required');
  if (title.length < MEETUP_TITLE_MIN_LENGTH) return invalid('title', 'too_short');
  if (title.length > MEETUP_TITLE_MAX_LENGTH) return invalid('title', 'too_long');
  return { ok: true, value: title };
}

/**
 * `startsAt` as an ISO instant with offset. `requireFuture` (create, or when the date changes)
 * refuses the past; never more than MEETUP_MAX_DAYS_AHEAD ahead.
 */
export function parseStartsAt(
  value: unknown,
  { now = new Date(), requireFuture = true }: { now?: Date; requireFuture?: boolean } = {}
): MeetupParseResult<string> {
  if (isEmpty(value)) return invalid('startsAt', 'required');
  if (typeof value !== 'string' || !ISO_INSTANT_RE.test(value)) return invalid('startsAt', 'invalid');
  const time = Date.parse(value);
  if (Number.isNaN(time)) return invalid('startsAt', 'invalid');
  if (requireFuture && time <= now.getTime()) return invalid('startsAt', 'past');
  if (time > now.getTime() + MEETUP_MAX_DAYS_AHEAD * DAY_MS) return invalid('startsAt', 'too_far');
  return { ok: true, value: new Date(time).toISOString() };
}

/**
 * Pace range in s/km. Speed sports (SPORT_PRIMARY_METRIC = 'speed') may send km/h instead
 * (`speedMinKmh` / `speedMaxKmh`): the fastest speed becomes the minimum pace. Duration sports
 * take no pace. Each bound must be inside PACE_BOUNDS of the sport and min ≤ max.
 */
export function parseMeetupPace(
  sport: SportSlug,
  body: Record<string, unknown>
): MeetupParseResult<{ min: number | null; max: number | null }> {
  const speed = SPORT_PRIMARY_METRIC[sport] === 'speed';
  const read = (paceKey: 'paceMinSecPerKm' | 'paceMaxSecPerKm', speedKey: 'speedMaxKmh' | 'speedMinKmh') => {
    if (speed && !isEmpty(body[speedKey])) {
      const kmh = toNumber(body[speedKey]);
      const pace = typeof kmh === 'number' ? speedKmhToPace(kmh) : null;
      return pace === null ? undefined : pace;
    }
    const n = toNumber(body[paceKey]);
    return n === undefined ? undefined : n;
  };
  const min = read('paceMinSecPerKm', 'speedMaxKmh');
  const max = read('paceMaxSecPerKm', 'speedMinKmh');

  if (!hasPace(sport)) {
    if (min !== null) return invalid('paceMinSecPerKm', 'not_applicable');
    if (max !== null) return invalid('paceMaxSecPerKm', 'not_applicable');
    return { ok: true, value: { min: null, max: null } };
  }
  if (min === undefined) return invalid('paceMinSecPerKm', 'invalid');
  if (max === undefined) return invalid('paceMaxSecPerKm', 'invalid');
  if (min !== null && !isValidPaceFor(sport, min)) return invalid('paceMinSecPerKm', 'out_of_range');
  if (max !== null && !isValidPaceFor(sport, max)) return invalid('paceMaxSecPerKm', 'out_of_range');
  if (min !== null && max !== null && min > max) return invalid('paceMaxSecPerKm', 'range');
  return { ok: true, value: { min, max } };
}

/**
 * Validates a whole meetup. The backend's PATCH merges the stored meetup with the body and
 * runs this too, so the same rules apply to an edit (pass `requireFuture: false` when the date
 * does not change).
 */
export function parseMeetupPayload(
  body: Record<string, unknown>,
  options: { now?: Date; requireFuture?: boolean } = {}
): MeetupParseResult<MeetupPayload> {
  if (isEmpty(body.sport)) return invalid('sport', 'required');
  if (!isSportSlug(body.sport)) return invalid('sport', 'invalid');
  const sport = body.sport;

  let discipline: DisciplineSlug | null = null;
  if (!isEmpty(body.discipline)) {
    if (typeof body.discipline !== 'string') return invalid('discipline', 'invalid');
    if (!isDisciplineOf(sport, body.discipline)) return invalid('discipline', 'mismatch');
    discipline = body.discipline;
  }

  const groupId = optionalUuid('groupId', body.groupId);
  if (!groupId.ok) return groupId;
  const routeId = optionalUuid('routeId', body.routeId);
  if (!routeId.ok) return routeId;

  const title = parseMeetupTitle(body.title);
  if (!title.ok) return title;
  const description = optionalText('description', body.description, MEETUP_DESCRIPTION_MAX_LENGTH);
  if (!description.ok) return description;

  const startsAt = parseStartsAt(body.startsAt, options);
  if (!startsAt.ok) return startsAt;
  const timezone = isEmpty(body.timezone) ? DEFAULT_MEETUP_TIMEZONE : body.timezone;
  if (!isValidTimeZone(timezone)) return invalid('timezone', 'invalid');

  if (isEmpty(body.municipalityId)) return invalid('municipalityId', 'required');
  if (!isMunicipalityId(body.municipalityId)) return invalid('municipalityId', 'invalid');
  const municipalityId = body.municipalityId;

  const meetingPointName = optionalText('meetingPointName', body.meetingPointName, MEETUP_MEETING_POINT_MAX_LENGTH);
  if (!meetingPointName.ok) return meetingPointName;
  const lat = toNumber(body.meetingLatitude);
  const lng = toNumber(body.meetingLongitude);
  if (lat === undefined || (lat !== null && (lat < -90 || lat > 90))) return invalid('meetingLatitude', 'invalid');
  if (lng === undefined || (lng !== null && (lng < -180 || lng > 180))) return invalid('meetingLongitude', 'invalid');
  if ((lat === null) !== (lng === null)) return invalid(lat === null ? 'meetingLatitude' : 'meetingLongitude', 'required');

  const distance = toNumber(body.distanceKm);
  if (distance === undefined || (distance !== null && distance <= 0)) return invalid('distanceKm', 'invalid');
  if (distance !== null && distance > MEETUP_MAX_DISTANCE_KM) return invalid('distanceKm', 'too_many');
  const elevation = optionalInteger('elevationGainM', body.elevationGainM, 0, MEETUP_MAX_ELEVATION_GAIN_M);
  if (!elevation.ok) return elevation;
  const minutes = optionalInteger('estimatedMinutes', body.estimatedMinutes, 1, MEETUP_MAX_ESTIMATED_MINUTES);
  if (!minutes.ok) return minutes;

  let level: Level | null = null;
  if (!isEmpty(body.level)) {
    if (!isLevel(body.level)) return invalid('level', 'invalid');
    level = body.level;
  }

  const pace = parseMeetupPace(sport, body);
  if (!pace.ok) return pace;

  const attributes = parseSportAttributes(sport, 'meetup', body.attributes);
  if (attributes === null) return invalid('attributes', 'invalid');

  let maxParticipants: number | null = null;
  if (!isEmpty(body.maxParticipants)) {
    maxParticipants = parseMaxMeetupParticipants(body.maxParticipants);
    if (maxParticipants === null) return invalid('maxParticipants', 'invalid');
  }

  let visibility: Visibility | null = null;
  if (!isEmpty(body.visibility)) {
    if (!(VISIBILITIES as readonly unknown[]).includes(body.visibility)) return invalid('visibility', 'invalid');
    visibility = body.visibility as Visibility;
  }

  const urls: Record<'instagramUrl' | 'facebookUrl' | 'stravaUrl', string | null> = {
    instagramUrl: null,
    facebookUrl: null,
    stravaUrl: null,
  };
  for (const key of ['instagramUrl', 'facebookUrl', 'stravaUrl'] as const) {
    const url = optionalUrl(key, body[key]);
    if (!url.ok) return url;
    urls[key] = url.value;
  }

  const value: MeetupPayload = {
    sport,
    discipline,
    groupId: groupId.value,
    routeId: routeId.value,
    title: title.value,
    description: description.value,
    startsAt: startsAt.value,
    timezone,
    municipalityId,
    meetingPointName: meetingPointName.value,
    meetingLatitude: lat,
    meetingLongitude: lng,
    distanceKm: distance === null ? null : Math.round(distance * 100) / 100,
    elevationGainM: elevation.value,
    estimatedMinutes: minutes.value,
    level,
    paceMinSecPerKm: pace.value.min,
    paceMaxSecPerKm: pace.value.max,
    attributes,
    maxParticipants,
    visibility,
    ...urls,
  };

  for (const field of MEETUP_REQUIRED_FIELDS[sport]) {
    if ((value as unknown as Record<string, unknown>)[field] === null) return invalid(field, 'required');
  }
  return { ok: true, value };
}

/** Cancellation reason: required, trimmed, MIN..MAX characters. */
export function parseCancellationReason(value: unknown): MeetupParseResult<string> {
  if (typeof value !== 'string' || !value.trim()) return invalid('reason', 'required');
  const reason = value.trim();
  if (reason.length < MEETUP_CANCEL_REASON_MIN_LENGTH) return invalid('reason', 'too_short');
  if (reason.length > MEETUP_CANCEL_REASON_MAX_LENGTH) return invalid('reason', 'too_long');
  return { ok: true, value: reason };
}

/** Comment text: required, trimmed, at most MEETUP_COMMENT_MAX_LENGTH. */
export function parseCommentContent(value: unknown): MeetupParseResult<string> {
  if (typeof value !== 'string' || !value.trim()) return invalid('content', 'required');
  const content = value.trim();
  if (content.length > MEETUP_COMMENT_MAX_LENGTH) return invalid('content', 'too_long');
  return { ok: true, value: content };
}

/** Guest name: required, whitespace collapsed, at most MEETUP_GUEST_NAME_MAX_LENGTH. */
export function parseGuestName(value: unknown): MeetupParseResult<string> {
  if (typeof value !== 'string') return invalid('name', 'required');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) return invalid('name', 'required');
  if (name.length > MEETUP_GUEST_NAME_MAX_LENGTH) return invalid('name', 'too_long');
  return { ok: true, value: name };
}

/** Slug base from a title (accent-stripped, `-` separated, ≤ 120). The backend appends an id suffix. */
export function slugifyMeetupTitle(title: string): string {
  const base = normalizeSearch(title)
    .replace(/ñ/g, 'n')
    .replace(/ç/g, 'c')
    .replace(/ /g, '-')
    .slice(0, 120)
    .replace(/-+$/g, '');
  return base || 'meetup';
}
