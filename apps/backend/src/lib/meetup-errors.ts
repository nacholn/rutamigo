import type { MeetupErrorCode, MeetupField, MeetupFieldError } from '@rutamigo/config';
import { fail } from './api-response';

/**
 * Failures the meetup libs hand back to the routes. Every one carries a stable `reason` (or
 * `field` + `code` for validation) the web translates; never SQL or internal messages.
 */
export interface MeetupFailure {
  ok: false;
  status: number;
  error: string;
  details: Record<string, unknown>;
}

const failure = (status: number, error: string, details: Record<string, unknown>): MeetupFailure => ({
  ok: false,
  status,
  error,
  details,
});

export const meetupFailures = {
  notFound: () => failure(404, 'Meetup not found', { reason: 'meetup_not_found' }),
  noProfile: () => failure(403, 'Profile required', { reason: 'no_profile' }),
  notManager: () => failure(403, 'Only the organiser or the group admins', { reason: 'not_meetup_manager' }),
  forbidden: (reason: string, extra: Record<string, unknown> = {}) =>
    failure(403, 'Not allowed', { reason, ...extra }),
  missing: (reason: string) => failure(404, 'Not found', { reason }),
  conflict: (reason: string, extra: Record<string, unknown> = {}) =>
    failure(409, 'Not allowed in the current state', { reason, ...extra }),
  field: (field: MeetupField | string, code: MeetupErrorCode | string, extra: Record<string, unknown> = {}) =>
    failure(400, 'Invalid meetup data', { field, code, ...extra }),
};

export const fieldFailure = (error: MeetupFieldError) => meetupFailures.field(error.field, error.code);

export const failureResponse = (f: MeetupFailure) => fail(f.error, f.status, f.details);

export const isFailure = (value: unknown): value is MeetupFailure =>
  typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
