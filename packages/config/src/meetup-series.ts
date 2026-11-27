/**
 * Recurring meetups ("citas fijas", Block 5). A series belongs to a group and holds a meetup
 * template plus a weekly rule; the backend materialises real meetups for the next
 * `horizonDays` (each one is an ordinary meetup with `series_id` + `series_occurrence_date`).
 *
 * Rule semantics (all pure, shared by web and backend):
 * - `weekly` every `intervalWeeks` (1..4) weeks on `weekdays` (ISO 1 = Monday … 7 = Sunday).
 * - The week count is anchored on the ISO week (Monday) of `startsOn`: with interval 2 the
 *   week of `startsOn` is "on", the next one "off", and so on. Days before `startsOn` (even in
 *   that first week) and after `endsOn` (inclusive bound) are never occurrences.
 * - `localTime` is a wall-clock time in `timezone`; each occurrence is converted to its own UTC
 *   instant, so 09:00 stays 09:00 across DST changes. A time inside the spring-forward gap
 *   (02:30 on the last Sunday of March in Europe/Madrid) moves forward by the gap (03:30 CEST);
 *   an ambiguous time on the fall-back day (02:30 on the last Sunday of October) takes the
 *   second one (02:30 CET, after the clocks go back). Both come from localDateTimeToInstant.
 */

import type { Visibility } from './constants';
import type { MeetupCounts, MeetupGroupRef, MeetupMunicipality, MeetupRouteRef, MeetupStatus } from './meetups';
import {
  DEFAULT_MEETUP_TIMEZONE,
  MEETUP_MAX_DAYS_AHEAD,
  isValidTimeZone,
  localDateTimeToInstant,
} from './meetups';
import {
  MEETUP_PAYLOAD_KEYS,
  parseMeetupPayload,
  type MeetupErrorCode,
  type MeetupField,
  type MeetupPayload,
} from './meetup-payload';
import type { SportAttributes } from './sport-attributes';
import type { DisciplineSlug, Level, SportSlug } from './sports';
import type { UserSummary } from './types';

// ── Constants ────────────────────────────────────────────────────────────────────

export const SERIES_FREQUENCIES = ['weekly'] as const;
export type SeriesFrequency = (typeof SERIES_FREQUENCIES)[number];

export const SERIES_MIN_INTERVAL_WEEKS = 1;
export const SERIES_MAX_INTERVAL_WEEKS = 4;
/** How far ahead occurrences are materialised. */
export const SERIES_DEFAULT_HORIZON_DAYS = 14;
export const SERIES_MIN_HORIZON_DAYS = 7;
export const SERIES_MAX_HORIZON_DAYS = 60;
/** Upcoming occurrences shown in the series detail. */
export const SERIES_DETAIL_OCCURRENCES = 8;
/** Edit scopes of PATCH /meetup-series/:id ("only this one" is PATCH /meetups/:id). */
export const SERIES_EDIT_SCOPES = ['future'] as const;
export type SeriesEditScope = (typeof SERIES_EDIT_SCOPES)[number];

/**
 * `cancellation_reason` (and `data.reasonCode` of the `meetup_cancelled` notification) of an
 * occurrence cancelled by the series itself. The web translates them.
 */
export const SERIES_CANCEL_REASONS = ['series_changed', 'series_ended'] as const;
export type SeriesCancelReason = (typeof SERIES_CANCEL_REASONS)[number];

export const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type IsoWeekday = (typeof ISO_WEEKDAYS)[number];

// ── Rule ─────────────────────────────────────────────────────────────────────────

export interface MeetupSeriesRule {
  frequency: SeriesFrequency;
  intervalWeeks: number;
  /** ISO weekdays, sorted, unique, non-empty. */
  weekdays: IsoWeekday[];
  /** "HH:MM" wall-clock time in `timezone`. */
  localTime: string;
  timezone: string;
  /** "YYYY-MM-DD" (in `timezone`). */
  startsOn: string;
  /** Inclusive last day; null = open-ended. */
  endsOn: string | null;
}

export interface SeriesOccurrence {
  /** Local date in the series timezone ("YYYY-MM-DD"). */
  occurrenceDate: string;
  /** ISO instant (UTC). */
  startsAt: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since 1970-01-01 of a valid "YYYY-MM-DD"; null when malformed or impossible. */
function dayNumber(date: string): number | null {
  const m = DATE_RE.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const check = new Date(t);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return Math.round(t / DAY_MS);
}

const fromDayNumber = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** Whether `value` is a real calendar date "YYYY-MM-DD". */
export const isIsoDate = (value: unknown): value is string => typeof value === 'string' && dayNumber(value) !== null;

/** "YYYY-MM-DD" + `days`. */
export function addDays(date: string, days: number): string {
  const n = dayNumber(date);
  if (n === null) throw new RangeError(`Invalid date: ${date}`);
  return fromDayNumber(n + days);
}

/** ISO weekday (1 = Monday … 7 = Sunday) of "YYYY-MM-DD". */
export function isoWeekday(date: string): IsoWeekday {
  const n = dayNumber(date);
  if (n === null) throw new RangeError(`Invalid date: ${date}`);
  // 1970-01-01 was a Thursday (4).
  return ((((((n + 3) % 7) + 7) % 7) + 1) as IsoWeekday);
}

/** The calendar date of `instant` in `timeZone` ("YYYY-MM-DD"). */
export function localDateInZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** "HH:MM" from "HH:MM" or "HH:MM:SS" (what Postgres returns for `time`). */
export const normalizeLocalTime = (value: string): string => value.slice(0, 5);

/** Whether `date` is an occurrence of the rule (ignoring any horizon). */
export function isOccurrenceDate(rule: MeetupSeriesRule, date: string): boolean {
  const day = dayNumber(date);
  const start = dayNumber(rule.startsOn);
  if (day === null || start === null || day < start) return false;
  if (rule.endsOn !== null) {
    const end = dayNumber(rule.endsOn);
    if (end === null || day > end) return false;
  }
  if (!rule.weekdays.includes(isoWeekday(date))) return false;
  const anchorMonday = start - (isoWeekday(rule.startsOn) - 1);
  const week = Math.floor((day - anchorMonday) / 7);
  return week % Math.max(1, rule.intervalWeeks) === 0;
}

/** The UTC instant of the occurrence on `date` (gap times move forward; see the header). */
export function occurrenceInstant(rule: Pick<MeetupSeriesRule, 'localTime' | 'timezone'>, date: string): Date | null {
  return localDateTimeToInstant(date, normalizeLocalTime(rule.localTime), rule.timezone);
}

/**
 * Occurrences from `fromDate` to `toDate` (both inclusive, local dates in the series zone),
 * in order. With `after`, only those that start strictly later (the backend passes "now").
 */
export function nextOccurrences(
  rule: MeetupSeriesRule,
  fromDate: string,
  toDate: string,
  { after }: { after?: Date } = {}
): SeriesOccurrence[] {
  const from = dayNumber(fromDate);
  const to = dayNumber(toDate);
  if (from === null || to === null || to < from) return [];
  const out: SeriesOccurrence[] = [];
  for (let n = from; n <= to; n++) {
    const date = fromDayNumber(n);
    if (!isOccurrenceDate(rule, date)) continue;
    const instant = occurrenceInstant(rule, date);
    if (!instant) continue;
    if (after && instant.getTime() <= after.getTime()) continue;
    out.push({ occurrenceDate: date, startsAt: instant.toISOString() });
  }
  return out;
}

/** Rule data for the UI ("every 2 weeks on Tue and Thu at 19:00"); no translated text. */
export interface MeetupSeriesRuleDescription {
  frequency: SeriesFrequency;
  intervalWeeks: number;
  everyWeek: boolean;
  weekdays: IsoWeekday[];
  localTime: string;
  timezone: string;
  startsOn: string;
  endsOn: string | null;
}

export function describeRule(rule: MeetupSeriesRule): MeetupSeriesRuleDescription {
  return {
    frequency: rule.frequency,
    intervalWeeks: rule.intervalWeeks,
    everyWeek: rule.intervalWeeks === 1,
    weekdays: [...rule.weekdays].sort((a, b) => a - b),
    localTime: normalizeLocalTime(rule.localTime),
    timezone: rule.timezone,
    startsOn: rule.startsOn,
    endsOn: rule.endsOn,
  };
}

// ── Validation ───────────────────────────────────────────────────────────────────

export type MeetupSeriesField =
  | MeetupField
  | 'template'
  | 'recurrence'
  | 'scope'
  | 'frequency'
  | 'intervalWeeks'
  | 'weekdays'
  | 'localTime'
  | 'startsOn'
  | 'endsOn'
  | 'horizonDays';

export interface MeetupSeriesFieldError {
  field: MeetupSeriesField;
  code: MeetupErrorCode;
}

export type SeriesParseResult<T> = { ok: true; value: T } | ({ ok: false } & MeetupSeriesFieldError);

const bad = (field: MeetupSeriesField, code: MeetupErrorCode) => ({ ok: false, field, code }) as const;
const isEmpty = (v: unknown) => v === undefined || v === null || v === '';
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What every occurrence copies: a MeetupPayload without date, zone or group. */
export type MeetupSeriesTemplate = Omit<MeetupPayload, 'startsAt' | 'timezone' | 'groupId'>;

/** Template keys a body may send (MEETUP_PAYLOAD_KEYS minus startsAt, timezone and groupId). */
export const SERIES_TEMPLATE_KEYS = MEETUP_PAYLOAD_KEYS.filter(
  (k) => k !== 'startsAt' && k !== 'timezone' && k !== 'groupId'
);

export interface MeetupSeriesRecurrence extends MeetupSeriesRule {
  horizonDays: number;
}

/** Keys of `recurrence` a body may send. */
export const SERIES_RECURRENCE_KEYS = [
  'frequency',
  'intervalWeeks',
  'weekdays',
  'localTime',
  'timezone',
  'startsOn',
  'endsOn',
  'horizonDays',
] as const;

/**
 * The template, with exactly the rules of parseMeetupPayload (sport, discipline, title, town,
 * pace, required fields per sport, attributes, capacity, visibility, URLs…). The date is not
 * part of it.
 */
export function parseSeriesTemplate(body: unknown): SeriesParseResult<MeetupSeriesTemplate> {
  if (!isObject(body)) return bad('template', 'required');
  const input: Record<string, unknown> = {};
  for (const key of SERIES_TEMPLATE_KEYS) input[key] = body[key];
  // Any valid future instant: the date is validated by the recurrence, not here.
  const now = new Date();
  input.startsAt = new Date(now.getTime() + DAY_MS).toISOString();
  input.timezone = DEFAULT_MEETUP_TIMEZONE;
  const parsed = parseMeetupPayload(input, { now, requireFuture: false });
  if (!parsed.ok) return parsed;
  const { startsAt: _s, timezone: _t, groupId: _g, ...template } = parsed.value;
  return { ok: true, value: template };
}

function integerIn(field: MeetupSeriesField, value: unknown, min: number, max: number): SeriesParseResult<number> {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n)) return bad(field, 'invalid');
  if (n < min || n > max) return bad(field, 'out_of_range');
  return { ok: true, value: n };
}

/**
 * The recurrence. `now` decides "today" in the series zone: `startsOn` may not be in the past
 * when `requireFutureStart` (create, or when it changes) and never more than
 * MEETUP_MAX_DAYS_AHEAD ahead; `endsOn` ≥ `startsOn` (`range`) and not before today (`past`,
 * only when `requireFutureEnd`: an edit that keeps an old `endsOn` is accepted).
 */
export function parseSeriesRecurrence(
  body: unknown,
  {
    now = new Date(),
    requireFutureStart = true,
    requireFutureEnd = true,
  }: { now?: Date; requireFutureStart?: boolean; requireFutureEnd?: boolean } = {}
): SeriesParseResult<MeetupSeriesRecurrence> {
  if (!isObject(body)) return bad('recurrence', 'required');

  const frequency = isEmpty(body.frequency) ? 'weekly' : body.frequency;
  if (!(SERIES_FREQUENCIES as readonly unknown[]).includes(frequency)) return bad('frequency', 'invalid');

  const interval = isEmpty(body.intervalWeeks)
    ? ({ ok: true, value: 1 } as const)
    : integerIn('intervalWeeks', body.intervalWeeks, SERIES_MIN_INTERVAL_WEEKS, SERIES_MAX_INTERVAL_WEEKS);
  if (!interval.ok) return interval;

  if (isEmpty(body.weekdays)) return bad('weekdays', 'required');
  if (!Array.isArray(body.weekdays) || body.weekdays.length > 7) return bad('weekdays', 'invalid');
  if (body.weekdays.length === 0) return bad('weekdays', 'required');
  const weekdays = new Set<IsoWeekday>();
  for (const d of body.weekdays) {
    if (!(ISO_WEEKDAYS as readonly unknown[]).includes(d)) return bad('weekdays', 'invalid');
    weekdays.add(d as IsoWeekday);
  }

  if (isEmpty(body.localTime)) return bad('localTime', 'required');
  if (typeof body.localTime !== 'string' || !TIME_RE.test(body.localTime)) return bad('localTime', 'invalid');
  const localTime = normalizeLocalTime(body.localTime);

  const timezone = isEmpty(body.timezone) ? DEFAULT_MEETUP_TIMEZONE : body.timezone;
  if (!isValidTimeZone(timezone)) return bad('timezone', 'invalid');
  const today = localDateInZone(now, timezone);

  if (isEmpty(body.startsOn)) return bad('startsOn', 'required');
  if (!isIsoDate(body.startsOn)) return bad('startsOn', 'invalid');
  const startsOn = body.startsOn;
  if (requireFutureStart && startsOn < today) return bad('startsOn', 'past');
  if (startsOn > addDays(today, MEETUP_MAX_DAYS_AHEAD)) return bad('startsOn', 'too_far');

  let endsOn: string | null = null;
  if (!isEmpty(body.endsOn)) {
    if (!isIsoDate(body.endsOn)) return bad('endsOn', 'invalid');
    endsOn = body.endsOn;
    if (endsOn < startsOn) return bad('endsOn', 'range');
    if (requireFutureEnd && endsOn < today) return bad('endsOn', 'past');
  }

  const horizon = isEmpty(body.horizonDays)
    ? ({ ok: true, value: SERIES_DEFAULT_HORIZON_DAYS } as const)
    : integerIn('horizonDays', body.horizonDays, SERIES_MIN_HORIZON_DAYS, SERIES_MAX_HORIZON_DAYS);
  if (!horizon.ok) return horizon;

  return {
    ok: true,
    value: {
      frequency: frequency as SeriesFrequency,
      intervalWeeks: interval.value,
      weekdays: [...weekdays].sort((a, b) => a - b),
      localTime,
      timezone,
      startsOn,
      endsOn,
      horizonDays: horizon.value,
    },
  };
}

export interface MeetupSeriesPayload {
  groupId: string;
  template: MeetupSeriesTemplate;
  recurrence: MeetupSeriesRecurrence;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /meetup-series body: `{ groupId, template: {…meetup fields}, recurrence: {…} }`.
 * A series always belongs to a group (`groupId` required).
 */
export function parseSeriesPayload(
  body: Record<string, unknown>,
  { now = new Date() }: { now?: Date } = {}
): SeriesParseResult<MeetupSeriesPayload> {
  if (isEmpty(body.groupId)) return bad('groupId', 'required');
  if (typeof body.groupId !== 'string' || !UUID_RE.test(body.groupId)) return bad('groupId', 'invalid');
  const template = parseSeriesTemplate(body.template);
  if (!template.ok) return template;
  const recurrence = parseSeriesRecurrence(body.recurrence, { now, requireFutureStart: true });
  if (!recurrence.ok) return recurrence;
  return { ok: true, value: { groupId: body.groupId.toLowerCase(), template: template.value, recurrence: recurrence.value } };
}

/** `endsOn` of POST /meetup-series/:id/end: a real date, not before today in the zone. */
export function parseSeriesEndsOn(
  value: unknown,
  { now = new Date(), timezone, startsOn }: { now?: Date; timezone: string; startsOn: string }
): SeriesParseResult<string> {
  if (isEmpty(value)) return bad('endsOn', 'required');
  if (!isIsoDate(value)) return bad('endsOn', 'invalid');
  if (value < localDateInZone(now, timezone)) return bad('endsOn', 'past');
  if (value < startsOn) return bad('endsOn', 'range');
  return { ok: true, value };
}

// ── API shapes ───────────────────────────────────────────────────────────────────

/** `series` on MeetupSummary / MeetupDetail: the occurrence's series. */
export interface MeetupSeriesRef {
  id: string;
  /** Edited on its own ("only this one"): series edits no longer touch it. */
  detached: boolean;
}

/** The template as stored (capacity and visibility already resolved against the group). */
export interface MeetupSeriesTemplateView {
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  routeId: string | null;
  title: string;
  description: string | null;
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
  maxParticipants: number | null;
  visibility: Visibility;
  instagramUrl: string | null;
  facebookUrl: string | null;
  stravaUrl: string | null;
}

export interface MeetupSeriesOccurrenceItem {
  id: string;
  slug: string;
  occurrenceDate: string;
  startsAt: string;
  status: MeetupStatus;
  detached: boolean;
  counts: MeetupCounts;
}

/** GET /api/private/meetup-series?groupId= items. */
export interface MeetupSeriesSummary {
  id: string;
  group: MeetupGroupRef;
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  title: string;
  municipality: MeetupMunicipality;
  level: Level | null;
  rule: MeetupSeriesRuleDescription;
  horizonDays: number;
  isActive: boolean;
  pausedAt: string | null;
  nextOccurrence: { id: string; slug: string; startsAt: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetupSeriesPermissions {
  canEdit: boolean;
  canPause: boolean;
  canResume: boolean;
  canEnd: boolean;
}

/** GET /api/private/meetup-series/:id */
export interface MeetupSeriesDetail extends MeetupSeriesSummary {
  template: MeetupSeriesTemplateView;
  route: MeetupRouteRef | null;
  organizer: UserSummary | null;
  /** Next SERIES_DETAIL_OCCURRENCES occurrences (not yet started, cancelled ones included). */
  occurrences: MeetupSeriesOccurrenceItem[];
  permissions: MeetupSeriesPermissions;
}

/** What PATCH /meetup-series/:id did to the future occurrences. */
export interface MeetupSeriesApplied {
  /** Occupied occurrences updated in place. */
  updated: number;
  /** Empty occurrences deleted (and regenerated if their date is still in the rule). */
  replaced: number;
  /** Occupied occurrences whose date left the rule (cancelled, `series_changed`). */
  cancelled: number;
  /** Occurrences inserted by the regeneration. */
  created: number;
}

export interface MeetupSeriesUpdateResult {
  series: MeetupSeriesDetail;
  applied: MeetupSeriesApplied;
}
