import {
  ISO_WEEKDAYS,
  SERIES_MAX_INTERVAL_WEEKS,
  SPORT_PRIMARY_METRIC,
  formatPace,
  paceToSpeedKmh,
  isoWeekday,
  isIsoDate,
  parseSeriesPayload,
  type IsoWeekday,
  type MeetupDetail,
  type MeetupErrorCode,
  type MeetupPayload,
  type MeetupSeriesApplied,
  type MeetupSeriesDetail,
  type MeetupSeriesField,
  type MeetupSeriesRecurrence,
  type MeetupSeriesRuleDescription,
  type MeetupSeriesSummary,
  type MeetupSeriesTemplate,
  type MeetupSummary,
} from '@rutamigo/config';
import type { ApiResult } from './api';
import {
  MEETUP_STEP_FIELDS,
  changedPayload,
  stepOfField,
  type MeetupDraft,
  type MeetupDraftGroup,
  type MeetupFormError,
} from './meetup-draft';

/**
 * Recurring meetups on the web (docs/features/FEATURE_MEETUP_SERIES.md, "Web"): the repeat
 * inputs of the wizard, the POST / PATCH bodies, the rule summary and paths.
 */

// ── Paths ──────────────────────────────────────────────────────────────────────

export const seriesPath = (locale: string, id: string) => `/${locale}/private/meetup-series/${encodeURIComponent(id)}`;
export const groupSeriesPath = (locale: string, slug: string) => `/${locale}/private/groups/${encodeURIComponent(slug)}/series`;

// ── Repeat inputs ──────────────────────────────────────────────────────────────

/** What the "Repeat every week" inputs hold. The horizon is left to the backend default. */
export interface RepeatDraft {
  enabled: boolean;
  weekdays: IsoWeekday[];
  intervalWeeks: number;
  /** "YYYY-MM-DD" or '' (no end). */
  endsOn: string;
}

export const INTERVAL_OPTIONS = Array.from({ length: SERIES_MAX_INTERVAL_WEEKS }, (_, i) => i + 1);

/** Off, on the weekday of `date` (the meetup's date), every week, no end. */
export function defaultRepeat(date: string): RepeatDraft {
  return { enabled: false, weekdays: isIsoDate(date) ? [isoWeekday(date)] : [], intervalWeeks: 1, endsOn: '' };
}

export function toggleWeekday(weekdays: readonly IsoWeekday[], day: IsoWeekday): IsoWeekday[] {
  const next = weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day];
  return next.sort((a, b) => a - b);
}

/** Only owner / admins of the selected group may create a series. */
export const canRepeat = (group: MeetupDraftGroup | null) => Boolean(group?.canManage);

/** `recurrence` from the inputs: weekdays + interval + end, time and first day from the meetup's date. */
export function recurrenceOf(draft: Pick<MeetupDraft, 'date' | 'time' | 'timezone'>, repeat: RepeatDraft) {
  return {
    frequency: 'weekly' as const,
    intervalWeeks: repeat.intervalWeeks,
    weekdays: [...repeat.weekdays].sort((a, b) => a - b),
    localTime: draft.time,
    timezone: draft.timezone,
    startsOn: draft.date,
    endsOn: repeat.endsOn || null,
  };
}

/** The template: the validated meetup payload without startsAt, timezone and groupId. */
export function templateOf(payload: MeetupPayload): MeetupSeriesTemplate {
  const { startsAt: _s, timezone: _t, groupId: _g, ...template } = payload;
  return template;
}

/** POST /meetup-series body. */
export function seriesBody(draft: MeetupDraft, repeat: RepeatDraft, payload: MeetupPayload) {
  return { groupId: draft.group?.id ?? '', template: templateOf(payload), recurrence: recurrenceOf(draft, repeat) };
}

/** Fields of the repeat inputs (shown by SeriesRepeatFields, on step 1). */
export const REPEAT_FIELDS = ['weekdays', 'intervalWeeks', 'endsOn', 'frequency', 'horizonDays', 'recurrence'] as const;

export interface SeriesFormError {
  field: MeetupSeriesField;
  code: MeetupErrorCode;
  values?: Record<string, number>;
}

/**
 * Where a series error shows: repeat fields (weekdays, interval, end) next to the repeat
 * inputs; `startsOn` / `localTime` on the meetup's date input; the rest on their meetup field.
 */
export function splitSeriesError(error: SeriesFormError): { repeat?: SeriesFormError; form?: MeetupFormError } {
  if (isRepeatField(error.field)) return { repeat: error };
  if (error.field === 'startsOn' || error.field === 'localTime') return { form: { ...error, field: 'startsAt' } };
  if (error.field === 'template' || error.field === 'scope') return { repeat: { ...error, field: 'recurrence' } };
  return { form: error as MeetupFormError };
}

export const isRepeatField = (field: string) => (REPEAT_FIELDS as readonly string[]).includes(field);

/** Step (0 basics · 1 details · 2 plan) of a series error. */
export const seriesStepOfField = (field: string) => (isRepeatField(field) ? 0 : stepOfField(field));

/** Validates the POST body with the shared parser; the first error, ready for the form. */
export function validateSeriesBody(body: Record<string, unknown>, now?: Date): SeriesFormError | null {
  const result = parseSeriesPayload(body, { now });
  return result.ok ? null : { field: result.field, code: result.code };
}

/** A 400 `{ field, code, max? }` of the series API as a form error. */
export function seriesErrorFromApi(details: unknown): SeriesFormError | null {
  const d = details as { field?: unknown; code?: unknown; max?: unknown } | undefined;
  if (typeof d?.field !== 'string' || typeof d.code !== 'string') return null;
  return {
    field: d.field as MeetupSeriesField,
    code: d.code as MeetupErrorCode,
    ...(typeof d.max === 'number' ? { values: { max: d.max } } : {}),
  };
}

// ── Rule summary ───────────────────────────────────────────────────────────────

/** Localized weekday name of an ISO weekday (2024-01-01 was a Monday). */
export function weekdayName(day: IsoWeekday, locale: string, width: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day, 12)));
}

export const WEEKDAY_OPTIONS = ISO_WEEKDAYS;

/** "19:30" → "19:30" / "7:30 PM" in the locale. */
export function formatLocalTime(localTime: string, locale: string): string {
  const [h, m] = localTime.split(':').map(Number);
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1, h ?? 0, m ?? 0))
  );
}

/** "30 jun" (with the year when it is not this year). */
export function formatShortDate(date: string, locale: string, now: Date = new Date()): string {
  const [y, mo, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...(y !== now.getUTCFullYear() ? { year: 'numeric' } : {}),
  }).format(new Date(Date.UTC(y!, mo! - 1, d!, 12)));
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * "Every Tuesday and Thursday at 19:30 · every 2 weeks · until 30 Jun", built from the rule
 * data with `series.rule.*` messages and Intl (weekday names, list, time, date).
 */
export function ruleSummaryParts(
  rule: Pick<MeetupSeriesRuleDescription, 'weekdays' | 'intervalWeeks' | 'localTime' | 'endsOn'>,
  locale: string,
  t: Translate,
  now?: Date
): string[] {
  const names = rule.weekdays.map((d) => weekdayName(d, locale));
  const days = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
  const parts = [t('rule.weekly', { days, time: formatLocalTime(rule.localTime, locale) })];
  if (rule.intervalWeeks > 1) parts.push(t('rule.interval', { count: rule.intervalWeeks }));
  if (rule.endsOn) parts.push(t('rule.until', { date: formatShortDate(rule.endsOn, locale, now) }));
  return parts;
}

export const ruleSummary = (...args: Parameters<typeof ruleSummaryParts>) => ruleSummaryParts(...args).join(' · ');

/** The toast after PATCH: what happened to the future occurrences. */
export function appliedSummary(applied: MeetupSeriesApplied, t: Translate): string {
  const parts = [
    applied.updated > 0 ? t('applied.updated', { count: applied.updated }) : null,
    applied.created > 0 ? t('applied.created', { count: applied.created }) : null,
    applied.cancelled > 0 ? t('applied.cancelled', { count: applied.cancelled }) : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length ? `${t('applied.saved')} ${parts.join(' · ')}` : t('applied.saved');
}

// ── Occurrences as cards ───────────────────────────────────────────────────────

/** A series occurrence as the MeetupCard reads it (the template's facts + the occurrence's own state). */
export function occurrenceCard(series: MeetupSeriesDetail, occurrence: MeetupSeriesDetail['occurrences'][number]): MeetupSummary {
  const tpl = series.template;
  return {
    id: occurrence.id,
    slug: occurrence.slug,
    sport: series.sport,
    discipline: series.discipline,
    title: series.title,
    startsAt: occurrence.startsAt,
    timezone: series.rule.timezone,
    municipality: series.municipality,
    group: series.group,
    level: series.level,
    paceMinSecPerKm: tpl.paceMinSecPerKm,
    paceMaxSecPerKm: tpl.paceMaxSecPerKm,
    distanceKm: tpl.distanceKm,
    elevationGainM: tpl.elevationGainM,
    estimatedMinutes: tpl.estimatedMinutes,
    visibility: tpl.visibility,
    status: occurrence.status,
    counts: occurrence.counts,
    mainImagePathBase: null,
    distanceFromKm: null,
    myStatus: null,
    isOrganizer: false,
    series: { id: series.id, detached: occurrence.detached },
  };
}

// ── Edit ───────────────────────────────────────────────────────────────────────

/** The form of a series: the template's fields, startsOn / localTime / timezone as the date inputs. */
export function seriesToDraft(series: MeetupSeriesDetail, group: MeetupDraftGroup | null): MeetupDraft {
  const tpl = series.template;
  const metric = SPORT_PRIMARY_METRIC[tpl.sport];
  const pace = (v: number | null) => (v === null || metric !== 'pace' ? '' : formatPace(v));
  const speed = (v: number | null) => (v === null || metric !== 'speed' ? '' : String(paceToSpeedKmh(v)));
  const minutes = tpl.estimatedMinutes;
  return {
    group: group ?? {
      id: series.group.id,
      slug: series.group.slug,
      name: series.group.name,
      sports: [tpl.sport],
      visibility: tpl.visibility,
      maxMeetupParticipants: tpl.maxParticipants ?? 0,
    },
    sport: tpl.sport,
    discipline: tpl.discipline ?? '',
    date: series.rule.startsOn,
    time: series.rule.localTime,
    timezone: series.rule.timezone,
    municipality: series.municipality,
    title: tpl.title,
    description: tpl.description ?? '',
    meetingPointName: tpl.meetingPointName ?? '',
    meetingLatitude: tpl.meetingLatitude,
    meetingLongitude: tpl.meetingLongitude,
    distanceKm: tpl.distanceKm === null ? '' : String(tpl.distanceKm),
    elevationGainM: tpl.elevationGainM === null ? '' : String(tpl.elevationGainM),
    durationHours: minutes === null ? '' : String(Math.floor(minutes / 60)),
    durationMinutes: minutes === null ? '' : String(minutes % 60),
    level: tpl.level ?? '',
    paceMin: pace(tpl.paceMinSecPerKm),
    paceMax: pace(tpl.paceMaxSecPerKm),
    speedMin: speed(tpl.paceMaxSecPerKm),
    speedMax: speed(tpl.paceMinSecPerKm),
    attributes: Object.fromEntries(Object.entries(tpl.attributes).filter(([, v]) => v === true)) as Record<string, boolean>,
    maxParticipants: tpl.maxParticipants === null ? '' : String(tpl.maxParticipants),
    visibility: tpl.visibility,
    instagramUrl: tpl.instagramUrl ?? '',
    facebookUrl: tpl.facebookUrl ?? '',
    stravaUrl: tpl.stravaUrl ?? '',
  };
}

export function seriesToRepeat(series: Pick<MeetupSeriesSummary, 'rule'>): RepeatDraft {
  return {
    enabled: true,
    weekdays: [...series.rule.weekdays],
    intervalWeeks: series.rule.intervalWeeks,
    endsOn: series.rule.endsOn ?? '',
  };
}

/** Template keys a PATCH may carry (never sport, group, date or zone). */
const TEMPLATE_KEYS = new Set(
  (['details', 'plan', 'basics'] as const)
    .flatMap((step) => MEETUP_STEP_FIELDS[step])
    .filter((f) => f !== 'sport' && f !== 'groupId' && f !== 'startsAt' && f !== 'timezone')
);

export interface SeriesPatch {
  scope: 'future';
  template?: Partial<MeetupSeriesTemplate>;
  recurrence?: Partial<MeetupSeriesRecurrence>;
}

/** PATCH body with only what changed: template keys from the inputs, recurrence keys one by one. */
export function seriesPatch(
  original: { draft: MeetupDraft; repeat: RepeatDraft },
  next: { draft: MeetupDraft; repeat: RepeatDraft },
  payload: MeetupPayload
): SeriesPatch {
  const patch: SeriesPatch = { scope: 'future' };
  const changed = changedPayload(original.draft, next.draft, payload);
  const template = Object.fromEntries(Object.entries(changed).filter(([k]) => TEMPLATE_KEYS.has(k as never)));
  if (Object.keys(template).length) patch.template = template as Partial<MeetupSeriesTemplate>;

  const before = recurrenceOf(original.draft, original.repeat);
  const after = recurrenceOf(next.draft, next.repeat);
  const recurrence: Record<string, unknown> = {};
  for (const key of ['intervalWeeks', 'weekdays', 'localTime', 'timezone', 'startsOn', 'endsOn'] as const) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) recurrence[key] = after[key];
  }
  if (Object.keys(recurrence).length) patch.recurrence = recurrence as Partial<MeetupSeriesRecurrence>;
  return patch;
}

export const isEmptyPatch = (patch: SeriesPatch) => !patch.template && !patch.recurrence;

// ── Detail helpers ─────────────────────────────────────────────────────────────

/** Whether the occurrence page should ask "only this / this and following" before editing. */
export function asksEditScope(meetup: Pick<MeetupDetail, 'series' | 'group' | 'permissions'>): boolean {
  const role = meetup.group?.membership?.status === 'active' ? meetup.group.membership.role : null;
  return Boolean(meetup.series && meetup.permissions.canEdit && (role === 'owner' || role === 'admin'));
}

/** `details.reason` of a failed series call → `series.errors.<key>`. */
export function seriesErrorKey(result: ApiResult<unknown>): 'notFound' | 'notManager' | 'membershipRequired' | 'network' | 'generic' {
  if (result.ok) return 'generic';
  const reason = (result.details as { reason?: unknown } | undefined)?.reason;
  if (reason === 'group_manager_required') return 'notManager';
  if (reason === 'group_membership_required') return 'membershipRequired';
  if (reason === 'series_not_found' || result.status === 404) return 'notFound';
  if (result.error === 'network' || result.status === 0) return 'network';
  return 'generic';
}
