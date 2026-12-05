import {
  DEFAULT_MEETUP_TIMEZONE,
  GROUP_NEAR_DEFAULT_RADIUS_KM,
  SPORT_PRIMARY_METRIC,
  canStartMeetupAt,
  formatPace,
  isAttendanceWindowOpen,
  isGroupManager,
  isLevel,
  isMunicipalityId,
  isSportSlug,
  publicPath,
  isValidTimeZone,
  paceToSpeedKmh,
  type MeetupDetail,
  type MeetupStatus,
  type SportSlug,
} from '@rutamigo/config';
import type { ApiResult } from './api';
import { GROUP_RADIUS_OPTIONS } from './groups';

/**
 * Meetups on the web (docs/features/FEATURE_MEETUPS.md, "Web"): paths, tabs, filters, dates in
 * the viewer's time zone, pace/speed display, the subfooter state machine and error keys.
 */

// ── Paths ──────────────────────────────────────────────────────────────────────

export const privateMeetupPath = (locale: string, id: string) => `/${locale}/private/meetups/${encodeURIComponent(id)}`;
export const publicMeetupPath = (locale: string, idOrSlug: string) => publicPath(locale, 'meetups', idOrSlug);
export const newMeetupPath = (locale: string, group?: string | null) =>
  `/${locale}/private/meetups/new${group ? `?group=${encodeURIComponent(group)}` : ''}`;

// ── Time zones and days ────────────────────────────────────────────────────────

/** The browser's IANA zone (never UTC by accident); Madrid when the runtime does not say. */
export function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(zone) ? zone : DEFAULT_MEETUP_TIMEZONE;
  } catch {
    return DEFAULT_MEETUP_TIMEZONE;
  }
}

/** Wall-clock day ("2026-12-05") of an instant in `timeZone`. */
export function dayKeyOf(instant: Date | string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Wall-clock time ("09:30") of an instant in `timeZone`. */
export function timeKeyOf(instant: Date | string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

/** Today in the viewer's zone (not in UTC: at 00:30 in Madrid it is already tomorrow there). */
export const todayKey = (timeZone: string, now: Date = new Date()) => dayKeyOf(now, timeZone);

/** "2026-12-31" + 1 → "2027-01-01". */
export function addDaysToKey(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d! + days));
  return date.toISOString().slice(0, 10);
}

export interface DayGroup<T> {
  day: string;
  items: T[];
}

/**
 * Consecutive meetups on the same wall-clock day of `timeZone` (lists come sorted by start, past
 * ones newest first), so the headers follow the list's own order.
 */
export function groupMeetupsByDay<T extends { startsAt: string }>(items: readonly T[], timeZone: string): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const day = dayKeyOf(item.startsAt, timeZone);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

export type RelativeDay = 'today' | 'tomorrow' | 'yesterday' | null;

export function relativeDay(day: string, timeZone: string, now: Date = new Date()): RelativeDay {
  const today = todayKey(timeZone, now);
  if (day === today) return 'today';
  if (day === addDaysToKey(today, 1)) return 'tomorrow';
  if (day === addDaysToKey(today, -1)) return 'yesterday';
  return null;
}

/** "sábado, 5 de diciembre" for a day key (the key is already in the viewer's zone). */
export function formatDayKey(day: string, locale: string, { withYear = false }: { withYear?: boolean } = {}): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(new Date(Date.UTC(y!, m! - 1, d!, 12)));
}

/** "09:30" in the viewer's locale and zone. */
export function formatMeetupTime(instant: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(instant));
}

/** "sáb, 5 dic · 09:30" (cards, summaries). */
export function formatMeetupShort(instant: string, locale: string, timeZone: string): string {
  const date = new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(instant)
  );
  return `${date} · ${formatMeetupTime(instant, locale, timeZone)}`;
}

/** Whole minutes from `now` to the start (negative once started). */
export const minutesUntil = (instant: string, now: Date = new Date()) =>
  Math.round((new Date(instant).getTime() - now.getTime()) / 60000);

/** Countdown chip: "in 45 min", "in 5 h", "in 3 days"; null once it has started or > 30 days. */
export function countdownOf(instant: string, now: Date = new Date()): { unit: 'minutes' | 'hours' | 'days'; value: number } | null {
  const minutes = minutesUntil(instant, now);
  if (minutes <= 0) return null;
  if (minutes < 60) return { unit: 'minutes', value: minutes };
  if (minutes < 48 * 60) return { unit: 'hours', value: Math.round(minutes / 60) };
  const days = Math.round(minutes / (24 * 60));
  return days > 30 ? null : { unit: 'days', value: days };
}

/** "2 h 30 min", "45 min" (estimated duration). */
export function formatDuration(minutes: number): { hours: number; minutes: number } {
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

// ── Pace / speed ───────────────────────────────────────────────────────────────

/**
 * How a meetup's pace range reads: running/trail "5:00–6:00" (min/km, fast to slow), cycling in
 * km/h ("22–28", slow to fast: the fastest pace is the top speed), trekking nothing.
 */
export function meetupPaceRange(
  sport: SportSlug,
  min: number | null,
  max: number | null,
  locale: string
): { kind: 'pace' | 'speed'; value: string } | null {
  const metric = SPORT_PRIMARY_METRIC[sport];
  if (metric === 'duration' || (min === null && max === null)) return null;
  const join = (a: string | null, b: string | null) => (a && b && a !== b ? `${a}–${b}` : (a ?? b ?? ''));
  if (metric === 'pace') {
    return { kind: 'pace', value: join(min === null ? null : formatPace(min), max === null ? null : formatPace(max)) };
  }
  const kmh = (pace: number | null) =>
    pace === null ? null : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(paceToSpeedKmh(pace));
  return { kind: 'speed', value: join(kmh(max), kmh(min)) };
}

// ── List tabs and filters ──────────────────────────────────────────────────────

export const MEETUPS_TABS = ['upcoming', 'going', 'organised', 'past'] as const;
export type MeetupsTab = (typeof MEETUPS_TABS)[number];

export function readMeetupsTab(value: string | null | undefined): MeetupsTab {
  return (MEETUPS_TABS as readonly string[]).includes(value ?? '') ? (value as MeetupsTab) : 'upcoming';
}

/**
 * Query-string filters of the meetup search ('' = any). `municipality` + `area` as in groups
 * ('' that town · near within `radius` km · province); `from` / `to` are days (YYYY-MM-DD) in the
 * viewer's zone, sent with `timezone`.
 */
export const MEETUP_FILTER_DEFAULTS = {
  sport: '',
  discipline: '',
  level: '',
  municipality: '',
  area: '',
  radius: '',
  from: '',
  to: '',
};
export type MeetupFilterValues = typeof MEETUP_FILTER_DEFAULTS;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function readMeetupRadius(value: string): number {
  const n = Number(value);
  return (GROUP_RADIUS_OPTIONS as readonly number[]).includes(n) ? n : GROUP_NEAR_DEFAULT_RADIUS_KM;
}

/** The filters as GET /api/{public,private}/meetups params (invalid values dropped). */
export function meetupFilterParams(filters: MeetupFilterValues, timeZone: string): Record<string, string> {
  const params: Record<string, string> = {};
  const sport = isSportSlug(filters.sport) ? filters.sport : null;
  if (sport) params.sport = sport;
  if (sport && filters.discipline) params.discipline = filters.discipline;
  if (isLevel(filters.level)) params.level = filters.level;
  if (isMunicipalityId(filters.municipality)) {
    if (filters.area === 'near') {
      params.near = filters.municipality;
      params.radiusKm = String(readMeetupRadius(filters.radius));
    } else if (filters.area === 'province') {
      params.provinceCode = filters.municipality.slice(0, 2);
    } else {
      params.municipalityId = filters.municipality;
    }
  }
  const from = DAY_RE.test(filters.from) ? filters.from : null;
  let to = DAY_RE.test(filters.to) ? filters.to : null;
  if (from && to && to < from) to = null;
  if (from) params.from = from;
  if (to) params.to = to;
  if (from || to) params.timezone = timeZone;
  return params;
}

/**
 * "My groups" chip of the Upcoming tab, kept in the URL as `?groups=mine` (outside the filter
 * panel, which the public list shares): GET /api/private/meetups?myGroups=true.
 */
export const MY_GROUPS_PARAM = 'groups';
export const MY_GROUPS_VALUE = 'mine';

export const readMyGroups = (value: string | null | undefined): boolean => value === MY_GROUPS_VALUE;

/**
 * What each tab fetches. Filters (and `myGroups`) only apply to "Upcoming" (`past` refuses date
 * bounds and `myGroups`).
 */
export function meetupsTabParams(
  tab: MeetupsTab,
  filters: MeetupFilterValues,
  timeZone: string,
  myGroups = false
): Record<string, string> {
  switch (tab) {
    case 'going':
      return { going: 'true' };
    case 'organised':
      return { organized: 'true', includeCancelled: 'true' };
    case 'past':
      return { past: 'true' };
    default:
      return { ...meetupFilterParams(filters, timeZone), ...(myGroups ? { myGroups: 'true' } : {}) };
  }
}

// ── Detail: who is looking and what they can do ────────────────────────────────

type DetailState = Pick<
  MeetupDetail,
  'status' | 'myStatus' | 'isOrganizer' | 'permissions' | 'counts' | 'group' | 'startsAt' | 'startedAt' | 'guests'
>;

/** Organiser or the group's owner / admins (the backend's canManage). */
export function isMeetupManager(meetup: Pick<MeetupDetail, 'isOrganizer' | 'group'>): boolean {
  if (meetup.isOrganizer) return true;
  const membership = meetup.group?.membership;
  return membership?.status === 'active' && isGroupManager(membership.role);
}

/**
 * The one sign-up action of the subfooter:
 * - `join` / `join_waitlist` (no seat left → the queue): not in and allowed to join
 * - `leave`: has a seat (never the organiser: they cancel instead)
 * - `leave_waitlist`: waiting in the queue
 * - `none`: started, finished, cancelled, organiser, or not allowed
 */
export type MeetupPrimaryAction = 'join' | 'join_waitlist' | 'leave' | 'leave_waitlist' | 'none';

export function meetupPrimaryAction(meetup: DetailState): MeetupPrimaryAction {
  if (meetup.status !== 'scheduled' || meetup.isOrganizer) return 'none';
  if (meetup.myStatus === 'signed_up') return 'leave';
  if (meetup.myStatus === 'waitlisted') return 'leave_waitlist';
  if (!meetup.permissions.canJoin) return 'none';
  return meetup.counts.seatsLeft === 0 ? 'join_waitlist' : 'join';
}

/** Guests a plain participant may still add; managers only have the seat cap (Infinity). */
export function guestsLeftFor(meetup: DetailState, viewerId: string | null, maxPerParticipant: number): number {
  if (meetup.status !== 'scheduled' || meetup.myStatus !== 'signed_up') return 0;
  if (meetup.counts.seatsLeft === 0) return 0;
  const seats = meetup.counts.seatsLeft ?? Number.POSITIVE_INFINITY;
  if (isMeetupManager(meetup)) return seats;
  const mine = meetup.guests.filter((g) => g.addedBy === viewerId).length;
  return Math.max(0, Math.min(seats, maxPerParticipant - mine));
}

export type MeetupManageAction = 'edit' | 'start' | 'finish' | 'attendance' | 'cancel' | 'reactivate';

/** Attendance is on for personal meetups and for groups that enabled it. */
export const meetupAttendanceEnabled = (meetup: Pick<MeetupDetail, 'group'>) =>
  meetup.group === null || meetup.group.attendanceEnabled;

/** The organiser's / admins' menu, in display order, for the state at `now`. */
export function meetupManageActions(meetup: DetailState, now: Date = new Date()): MeetupManageAction[] {
  if (!isMeetupManager(meetup)) return [];
  const actions: MeetupManageAction[] = [];
  const startable = canStartMeetupAt(meetup.startsAt, now);
  if (meetup.permissions.canEdit) actions.push('edit');
  if (meetup.status === 'scheduled' && startable) actions.push('start');
  if (meetup.status === 'in_progress' || (meetup.status === 'scheduled' && startable)) actions.push('finish');
  if (
    meetupAttendanceEnabled(meetup) &&
    meetup.status !== 'cancelled' &&
    isAttendanceWindowOpen(meetup.startsAt, meetup.startedAt, now)
  ) {
    actions.push('attendance');
  }
  if (meetup.permissions.canCancel) actions.push('cancel');
  if (meetup.permissions.canReactivate) actions.push('reactivate');
  return actions;
}

/** The progress line: scheduled → in progress → finished (cancelled replaces it). */
export const MEETUP_PROGRESS: readonly MeetupStatus[] = ['scheduled', 'in_progress', 'finished'];

// ── Errors ─────────────────────────────────────────────────────────────────────

/** Keys under `meetups.errors` (messages/*.json). */
export type MeetupErrorKey =
  | 'notFound'
  | 'organizerCannotLeave'
  | 'full'
  | 'guestLimit'
  | 'tooEarly'
  | 'inPast'
  | 'cancelled'
  | 'closed'
  | 'finished'
  | 'notEditable'
  | 'notCancellable'
  | 'notCancelled'
  | 'windowClosed'
  | 'participantWaitlisted'
  | 'attendanceDisabled'
  | 'membershipRequired'
  | 'notParticipant'
  | 'notAllowed'
  | 'notManager'
  | 'noProfile'
  | 'gone'
  | 'invalid'
  | 'network'
  | 'generic';

const REASON_KEYS: Record<string, MeetupErrorKey> = {
  meetup_not_found: 'notFound',
  organizer_cannot_leave: 'organizerCannotLeave',
  meetup_full: 'full',
  guest_limit: 'guestLimit',
  too_early: 'tooEarly',
  meetup_in_past: 'inPast',
  meetup_cancelled: 'cancelled',
  meetup_closed: 'closed',
  meetup_finished: 'finished',
  meetup_not_editable: 'notEditable',
  not_cancellable: 'notCancellable',
  not_cancelled: 'notCancelled',
  attendance_window_closed: 'windowClosed',
  participant_waitlisted: 'participantWaitlisted',
  attendance_disabled: 'attendanceDisabled',
  group_membership_required: 'membershipRequired',
  not_participant: 'notParticipant',
  not_allowed: 'notAllowed',
  not_meetup_manager: 'notManager',
  no_profile: 'noProfile',
  guest_not_found: 'gone',
  participant_not_found: 'gone',
  comment_not_found: 'gone',
};

/** `details.reason` of a failed meetup call. */
export function meetupErrorReason(result: ApiResult<unknown>): string | null {
  if (result.ok) return null;
  const details = result.details as { reason?: unknown } | undefined;
  return typeof details?.reason === 'string' ? details.reason : null;
}

export function meetupErrorKey(result: ApiResult<unknown>): MeetupErrorKey {
  if (result.ok) return 'generic';
  const reason = meetupErrorReason(result);
  if (reason && REASON_KEYS[reason]) return REASON_KEYS[reason];
  if (result.status === 404) return 'notFound';
  if (result.status === 400) return 'invalid';
  if (result.error === 'network' || result.status === 0) return 'network';
  return 'generic';
}
