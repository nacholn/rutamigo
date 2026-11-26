/**
 * Meetups ("citas"): status, attendance and capacity. Ported from Bicicita's rides.
 */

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
