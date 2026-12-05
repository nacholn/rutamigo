/**
 * Meetups ("citas"): status, attendance and capacity. Ported from Bicicita's rides.
 */

import type { Visibility } from './constants';
import type { GroupMembership, ShowJoinConfirmation } from './groups';
import type { MeetupSeriesRef } from './meetup-series';
import type { SportAttributes } from './sport-attributes';
import type { DisciplineSlug, Level, SportSlug } from './sports';
import type { Municipality, UserSummary } from './types';

export const MEETUP_STATUSES = ['scheduled', 'in_progress', 'finished', 'cancelled'] as const;
export type MeetupStatus = (typeof MEETUP_STATUSES)[number];

/**
 * Where a participant stands on the meetup the organizer is running. `signed_up` means *not
 * yet verified*, so `no_show` and `did_not_finish` are needed to tell "did not come" from
 * "nobody has checked them yet".
 */
export const ATTENDANCE_STATUSES = [
  'signed_up',
  'present',
  'no_show',
  'completed',
  'did_not_finish',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return typeof value === 'string' && (ATTENDANCE_STATUSES as readonly string[]).includes(value);
}

/** Seat cap (participants + guests) a new group gives its meetups. */
export const DEFAULT_MAX_MEETUP_PARTICIPANTS = 49;
export const MIN_MAX_MEETUP_PARTICIPANTS = 1;
export const MAX_MAX_MEETUP_PARTICIPANTS = 1000;
/** At this many free seats or fewer the UI warns "Quedan X plazas". */
export const MEETUP_FEW_SEATS_THRESHOLD = 9;

/** True when no seat is left. `occupied` counts participants plus guests. */
export function isMeetupFull(occupied: number, max: number | null | undefined): boolean {
  return typeof max === 'number' && max > 0 && occupied >= max;
}

/** Free seats left, never negative; null when the meetup has no cap. */
export function getMeetupSeatsLeft(occupied: number, max: number | null | undefined): number | null {
  if (typeof max !== 'number' || max <= 0) return null;
  return Math.max(0, max - occupied);
}

/** A seat is still free but only a few are left (1..MEETUP_FEW_SEATS_THRESHOLD). */
export function hasFewMeetupSeatsLeft(occupied: number, max: number | null | undefined): boolean {
  const left = getMeetupSeatsLeft(occupied, max);
  return left !== null && left > 0 && left <= MEETUP_FEW_SEATS_THRESHOLD;
}

/** Validates an admin-entered cap; returns the integer or null when out of range. */
export function parseMaxMeetupParticipants(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n)) return null;
  if (n < MIN_MAX_MEETUP_PARTICIPANTS || n > MAX_MAX_MEETUP_PARTICIPANTS) return null;
  return n;
}

// ── Block 4: participation, lifecycle and API shapes ────────────────────────────

/**
 * Where a sign-up stands: a seat (`signed_up`) or a place in the queue (`waitlisted`).
 * Guests count toward capacity; waitlisted people do not. When a seat frees up the oldest
 * waitlisted person is promoted in the same transaction.
 */
export const PARTICIPANT_STATUSES = ['signed_up', 'waitlisted'] as const;
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];

export function isParticipantStatus(value: unknown): value is ParticipantStatus {
  return typeof value === 'string' && (PARTICIPANT_STATUSES as readonly string[]).includes(value);
}

export function isMeetupStatus(value: unknown): value is MeetupStatus {
  return typeof value === 'string' && (MEETUP_STATUSES as readonly string[]).includes(value);
}

export const MEETUP_TITLE_MIN_LENGTH = 3;
export const MEETUP_TITLE_MAX_LENGTH = 160;
export const MEETUP_DESCRIPTION_MAX_LENGTH = 5000;
export const MEETUP_MEETING_POINT_MAX_LENGTH = 200;
export const MEETUP_URL_MAX_LENGTH = 500;
export const MEETUP_CANCEL_REASON_MIN_LENGTH = 3;
export const MEETUP_CANCEL_REASON_MAX_LENGTH = 500;
export const MEETUP_COMMENT_MAX_LENGTH = 2000;
export const MEETUP_GUEST_NAME_MAX_LENGTH = 80;
/** Guests a plain participant may bring (organiser and group admins: only the seat cap). */
export const MEETUP_MAX_GUESTS_PER_PARTICIPANT = 3;
/** A meetup can be planned at most this far ahead. */
export const MEETUP_MAX_DAYS_AHEAD = 365;
export const MEETUP_MAX_DISTANCE_KM = 1000;
export const MEETUP_MAX_ELEVATION_GAIN_M = 20000;
/** 3 days: multi-day treks fit, typos do not. */
export const MEETUP_MAX_ESTIMATED_MINUTES = 4320;
/** First participants shown in the meetup detail. */
export const MEETUP_DETAIL_PARTICIPANTS = 12;
/** Timezone used when none is sent (also the database default). */
export const DEFAULT_MEETUP_TIMEZONE = 'Europe/Madrid';

/**
 * Attendance (roll call) window: from ATTENDANCE_OPENS_HOURS_BEFORE before the scheduled start
 * until ATTENDANCE_WINDOW_HOURS after the real (or scheduled) start. Starting a meetup earlier
 * than the window opens is refused too.
 */
export const ATTENDANCE_OPENS_HOURS_BEFORE = 2;
export const ATTENDANCE_WINDOW_HOURS = 24;

/**
 * Auto-close (worker): a meetup still scheduled / in progress is finished once its start +
 * estimated duration (MEETUP_AUTO_CLOSE_DEFAULT_MINUTES without one) + grace has passed.
 */
export const MEETUP_AUTO_CLOSE_DEFAULT_MINUTES = 240;
export const MEETUP_AUTO_CLOSE_GRACE_MINUTES = 120;

const HOUR_MS = 60 * 60 * 1000;

/** Whether the roll call can be taken at `now`. */
export function isAttendanceWindowOpen(
  startsAt: Date | string,
  startedAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  const scheduled = new Date(startsAt).getTime();
  const real = startedAt ? new Date(startedAt).getTime() : scheduled;
  const t = now.getTime();
  return t >= scheduled - ATTENDANCE_OPENS_HOURS_BEFORE * HOUR_MS && t <= real + ATTENDANCE_WINDOW_HOURS * HOUR_MS;
}

/** Whether "we're off" can be pressed at `now` (not before the attendance window opens). */
export function canStartMeetupAt(startsAt: Date | string, now: Date = new Date()): boolean {
  return now.getTime() >= new Date(startsAt).getTime() - ATTENDANCE_OPENS_HOURS_BEFORE * HOUR_MS;
}

// ── Time zones ──────────────────────────────────────────────────────────────────

const TIMEZONE_RE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;

/** An IANA zone name the runtime knows ("Europe/Madrid", "Atlantic/Canary", "UTC"). */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 50 || !TIMEZONE_RE.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Offset (ms) of `timeZone` from UTC at `instant`. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/**
 * Wall-clock date ("2026-12-05") and time ("09:30") in `timeZone` → the real instant (what the
 * web sends as `startsAt`). Null on malformed input or an unknown zone. A time inside the
 * spring-forward gap is moved forward, as calendars do.
 */
export function localDateTimeToInstant(date: string, time: string, timeZone: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t || !isValidTimeZone(timeZone)) return null;
  const [y, mo, da, h, mi] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  if (mo < 1 || mo > 12 || da < 1 || h > 23 || mi > 59) return null;
  const wall = Date.UTC(y, mo - 1, da, h, mi);
  if (new Date(wall).getUTCDate() !== da) return null;
  const first = wall - zoneOffsetMs(wall, timeZone);
  const second = wall - zoneOffsetMs(first, timeZone);
  return new Date(Math.max(first, second));
}

// ── API shapes ──────────────────────────────────────────────────────────────────

export type MeetupMunicipality = Pick<Municipality, 'id' | 'name' | 'provinceName'>;

export interface MeetupGroupRef {
  id: string;
  slug: string;
  name: string;
}

export interface MeetupCounts {
  /** People with a seat (the organiser included). */
  signedUp: number;
  guests: number;
  waitlisted: number;
  /** Seat cap (signed up + guests); null = no cap. */
  capacity: number | null;
  /** Free seats; null without a cap. */
  seatsLeft: number | null;
}

/** A meetup in lists (GET /api/private/meetups). */
export interface MeetupSummary {
  id: string;
  slug: string;
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  title: string;
  /** ISO instant (UTC). Show it in `timezone`. */
  startsAt: string;
  /** IANA zone the meetup was planned in. */
  timezone: string;
  municipality: MeetupMunicipality;
  group: MeetupGroupRef | null;
  level: Level | null;
  /** s/km (min = fastest). Speed sports show it with paceToSpeedKmh. */
  paceMinSecPerKm: number | null;
  paceMaxSecPerKm: number | null;
  distanceKm: number | null;
  elevationGainM: number | null;
  estimatedMinutes: number | null;
  visibility: Visibility;
  status: MeetupStatus;
  counts: MeetupCounts;
  mainImagePathBase: string | null;
  /** Only with the `near` filter: km from the reference town to the meetup's town. */
  distanceFromKm: number | null;
  /** The viewer's sign-up; null when not signed up. */
  myStatus: ParticipantStatus | null;
  isOrganizer: boolean;
  /**
   * Block 5: the recurring series this meetup is an occurrence of; null for a one-off meetup.
   * Optional so older clients and fixtures stay valid.
   */
  series?: MeetupSeriesRef | null;
}

export interface MeetupParticipant extends UserSummary {
  status: ParticipantStatus;
  attendanceStatus: AttendanceStatus;
  joinedAt: string;
  waitlistedAt: string | null;
  /** 1-based place in the queue (counting everyone waiting); null when signed up. */
  waitlistPosition: number | null;
  isOrganizer: boolean;
}

export interface MeetupGuest {
  id: string;
  name: string;
  attendanceStatus: AttendanceStatus;
  /** Who brought them (null when that account is gone). */
  addedBy: string | null;
  createdAt: string;
}

export interface MeetupPermissions {
  canEdit: boolean;
  canCancel: boolean;
  canReactivate: boolean;
  canManageAttendance: boolean;
  canJoin: boolean;
  canComment: boolean;
  /**
   * May add photos (organiser, signed-up participant or group owner / admin; not cancelled).
   * Limits are in GET /meetups/:id/images (`remaining`). Optional for older fixtures.
   */
  canUploadImages?: boolean;
}

export interface MeetupDetailGroup extends MeetupGroupRef {
  visibility: Visibility;
  /** Whether the web confirms before joining the group (`always · ask · none`). */
  showJoinConfirmation: ShowJoinConfirmation;
  attendanceEnabled: boolean;
  maxMeetupParticipants: number;
  /** The viewer's membership in the meetup's group. */
  membership: GroupMembership | null;
}

export interface MeetupRouteRef {
  id: string;
  slug: string;
  title: string;
}

/** GET /api/private/meetups/:idOrSlug */
export interface MeetupDetail extends Omit<MeetupSummary, 'group' | 'municipality'> {
  municipality: Municipality;
  group: MeetupDetailGroup | null;
  description: string | null;
  /** null = meet at the municipality centre. */
  meetingPointName: string | null;
  meetingLatitude: number | null;
  meetingLongitude: number | null;
  route: MeetupRouteRef | null;
  attributes: SportAttributes;
  instagramUrl: string | null;
  facebookUrl: string | null;
  stravaUrl: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  autoClosedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  organizer: UserSummary | null;
  /** First MEETUP_DETAIL_PARTICIPANTS signed-up people (block-filtered). */
  participants: MeetupParticipant[];
  guests: MeetupGuest[];
  myAttendanceStatus: AttendanceStatus | null;
  myWaitlistPosition: number | null;
  permissions: MeetupPermissions;
  /**
   * The meetup chat (open `/private/chat/{conversationId}`) when the viewer is a current member
   * of its conversation; null otherwise. Optional for older fixtures.
   */
  conversationId?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Public lists: no viewer data, only the organiser's display name. */
export interface PublicMeetupSummary extends Omit<MeetupSummary, 'myStatus' | 'isOrganizer'> {
  organizerName: string | null;
}

/** GET /api/public/meetups/:idOrSlug — no participants. */
export interface PublicMeetupDetail extends PublicMeetupSummary {
  description: string | null;
  meetingPointName: string | null;
  meetingLatitude: number | null;
  meetingLongitude: number | null;
  route: MeetupRouteRef | null;
  attributes: SportAttributes;
  instagramUrl: string | null;
  facebookUrl: string | null;
  stravaUrl: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  /**
   * First IMAGE_LIMITS.meetupPreview photos (path bases, oldest first; uploaders with inactive
   * accounts left out). The full list is GET /api/private/meetups/:id/images. Optional for
   * older clients and fixtures.
   */
  images?: string[];
}

export interface MeetupComment {
  id: string;
  content: string;
  replyToId: string | null;
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
  author: UserSummary;
  /** Author, organiser or group owner / admins. */
  canDelete: boolean;
}

/** PUT /api/private/meetups/:id/rsvp */
export interface MeetupRsvpResult {
  meetupId: string;
  status: ParticipantStatus;
  waitlistPosition: number | null;
  /** false when the viewer was already in (idempotent repeat). */
  changed: boolean;
  counts: MeetupCounts;
}

/** DELETE /api/private/meetups/:id/rsvp */
export interface MeetupLeaveResult {
  meetupId: string;
  left: boolean;
  counts: MeetupCounts;
}

// ── Admin panel ─────────────────────────────────────────────────────────────────

/** Date window of GET /api/webadmin/meetups: upcoming (soonest first), past or all (newest first). */
export const ADMIN_MEETUP_WHEN = ['upcoming', 'past', 'all'] as const;
export type AdminMeetupWhen = (typeof ADMIN_MEETUP_WHEN)[number];

export const ADMIN_MEETUPS_PAGE_SIZE = 25;

/** GET /api/webadmin/meetups: every meetup, whatever its visibility or group state. */
export interface AdminMeetup extends PublicMeetupSummary {
  createdBy: { userId: string; name: string } | null;
  /** The group exists but was deactivated (`group` is null then). */
  groupInactive: boolean;
  createdAt: string;
}

/** GET /api/webadmin/meetups/:id */
export interface AdminMeetupDetail extends AdminMeetup {
  description: string | null;
  meetingPointName: string | null;
  meetingLatitude: number | null;
  meetingLongitude: number | null;
  route: MeetupRouteRef | null;
  attributes: SportAttributes;
  instagramUrl: string | null;
  facebookUrl: string | null;
  stravaUrl: string | null;
  maxParticipants: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  updatedAt: string;
}
