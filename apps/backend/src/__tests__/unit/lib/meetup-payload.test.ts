import { describe, expect, it } from 'vitest';
import {
  MEETUP_COMMENT_MAX_LENGTH,
  NOTIFICATION_TYPES,
  PARTICIPANT_STATUSES,
  canStartMeetupAt,
  isAttendanceWindowOpen,
  isValidTimeZone,
  localDateTimeToInstant,
  parseCancellationReason,
  parseCommentContent,
  parseGuestName,
  parseMeetupPayload,
  slugifyMeetupTitle,
} from '@rutamigo/config';

const NOW = new Date('2026-12-01T10:00:00Z');
const base = {
  sport: 'trail',
  discipline: 'short',
  title: '  Trail   del sábado ',
  startsAt: '2026-12-05T08:30:00Z',
  timezone: 'Europe/Madrid',
  municipalityId: '36057',
  distanceKm: 15.5,
  elevationGainM: 600,
};
const parse = (body: Record<string, unknown>, opts = {}) => parseMeetupPayload(body, { now: NOW, ...opts });
const error = (body: Record<string, unknown>, opts = {}) => {
  const r = parse(body, opts);
  return r.ok ? null : { field: r.field, code: r.code };
};

describe('parseMeetupPayload', () => {
  it('accepts a valid meetup and normalises it', () => {
    const r = parse({ ...base, attributes: { poles_allowed: true }, paceMinSecPerKm: 330, paceMaxSecPerKm: '420' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      sport: 'trail',
      discipline: 'short',
      title: 'Trail del sábado',
      startsAt: '2026-12-05T08:30:00.000Z',
      timezone: 'Europe/Madrid',
      paceMinSecPerKm: 330,
      paceMaxSecPerKm: 420,
      attributes: { poles_allowed: true },
      maxParticipants: null,
      visibility: null,
      groupId: null,
    });
  });

  it('keeps the instant when an offset is given', () => {
    const r = parse({ ...base, startsAt: '2026-12-05T09:30:00+01:00' });
    expect(r.ok && r.value.startsAt).toBe('2026-12-05T08:30:00.000Z');
  });

  it('rejects a discipline of another sport', () => {
    expect(error({ ...base, discipline: 'road' })).toEqual({ field: 'discipline', code: 'mismatch' });
    expect(error({ ...base, sport: 'running', discipline: 'ultra', elevationGainM: undefined })).toEqual({
      field: 'discipline',
      code: 'mismatch',
    });
  });

  it('rejects unknown sports and missing required fields', () => {
    expect(error({ ...base, sport: 'swimming' })).toEqual({ field: 'sport', code: 'invalid' });
    expect(error({ ...base, sport: undefined })).toEqual({ field: 'sport', code: 'required' });
    expect(error({ ...base, title: 'ab' })).toEqual({ field: 'title', code: 'too_short' });
    expect(error({ ...base, municipalityId: undefined })).toEqual({ field: 'municipalityId', code: 'required' });
    expect(error({ ...base, municipalityId: '3605' })).toEqual({ field: 'municipalityId', code: 'invalid' });
  });

  it('applies the required fields of each sport', () => {
    expect(error({ ...base, elevationGainM: null })).toEqual({ field: 'elevationGainM', code: 'required' });
    expect(error({ ...base, sport: 'trekking', discipline: 'hiking' })).toEqual({
      field: 'estimatedMinutes',
      code: 'required',
    });
    expect(error({ ...base, sport: 'running', discipline: null, elevationGainM: null })).toBeNull();
    expect(error({ ...base, distanceKm: undefined })).toEqual({ field: 'distanceKm', code: 'required' });
  });

  it('refuses dates in the past, too far ahead and without an offset', () => {
    expect(error({ ...base, startsAt: '2026-11-30T08:30:00Z' })).toEqual({ field: 'startsAt', code: 'past' });
    expect(error({ ...base, startsAt: '2028-01-01T08:30:00Z' })).toEqual({ field: 'startsAt', code: 'too_far' });
    expect(error({ ...base, startsAt: '2026-12-05T08:30' })).toEqual({ field: 'startsAt', code: 'invalid' });
    expect(error({ ...base, startsAt: 'mañana' })).toEqual({ field: 'startsAt', code: 'invalid' });
    // An edit that keeps a past date is fine.
    expect(error({ ...base, startsAt: '2026-11-30T08:30:00Z' }, { requireFuture: false })).toBeNull();
  });

  it('validates the timezone (IANA) and defaults it', () => {
    expect(error({ ...base, timezone: 'Mars/Olympus' })).toEqual({ field: 'timezone', code: 'invalid' });
    expect(error({ ...base, timezone: '+01:00' })).toEqual({ field: 'timezone', code: 'invalid' });
    expect(error({ ...base, timezone: "Europe/Madrid'; DROP" })).toEqual({ field: 'timezone', code: 'invalid' });
    const r = parse({ ...base, timezone: undefined });
    expect(r.ok && r.value.timezone).toBe('Europe/Madrid');
    expect(error({ ...base, timezone: 'Atlantic/Canary' })).toBeNull();
  });

  it('checks pace bounds per sport', () => {
    // Running / trail: 120–1200 s/km.
    expect(error({ ...base, paceMinSecPerKm: 100 })).toEqual({ field: 'paceMinSecPerKm', code: 'out_of_range' });
    expect(error({ ...base, paceMaxSecPerKm: 1300 })).toEqual({ field: 'paceMaxSecPerKm', code: 'out_of_range' });
    expect(error({ ...base, paceMinSecPerKm: 400, paceMaxSecPerKm: 300 })).toEqual({
      field: 'paceMaxSecPerKm',
      code: 'range',
    });
    // Cycling: 60–720 s/km, so 100 s/km (36 km/h) is fine there.
    const cycling = { ...base, sport: 'cycling', discipline: 'road', elevationGainM: null };
    expect(error({ ...cycling, paceMinSecPerKm: 100 })).toBeNull();
    expect(error({ ...cycling, paceMaxSecPerKm: 800 })).toEqual({ field: 'paceMaxSecPerKm', code: 'out_of_range' });
    // Trekking is measured by duration: no pace.
    expect(
      error({ ...base, sport: 'trekking', discipline: 'hiking', estimatedMinutes: 240, paceMinSecPerKm: 600 })
    ).toEqual({ field: 'paceMinSecPerKm', code: 'not_applicable' });
  });

  it('converts km/h to pace for speed sports (fastest speed = minimum pace)', () => {
    const r = parse({ ...base, sport: 'cycling', discipline: 'road', speedMinKmh: '20', speedMaxKmh: 30 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.paceMinSecPerKm).toBe(120);
    expect(r.value.paceMaxSecPerKm).toBe(180);
    expect(error({ ...base, sport: 'cycling', discipline: 'road', speedMaxKmh: 80 })).toEqual({
      field: 'paceMinSecPerKm',
      code: 'out_of_range',
    });
    // Speed is ignored for pace sports.
    const trail = parse({ ...base, speedMaxKmh: 30 });
    expect(trail.ok && trail.value.paceMinSecPerKm).toBeNull();
  });

  it('validates the sport attributes for meetups', () => {
    expect(error({ ...base, attributes: { no_drop: true } })).toEqual({ field: 'attributes', code: 'invalid' });
    expect(error({ ...base, attributes: { poles_allowed: 'yes' } })).toEqual({ field: 'attributes', code: 'invalid' });
    expect(error({ ...base, attributes: [] })).toEqual({ field: 'attributes', code: 'invalid' });
    expect(error({ ...base, attributes: { poles_allowed: null } })).toBeNull();
  });

  it('validates the remaining fields', () => {
    expect(error({ ...base, meetingLatitude: 42.2 })).toEqual({ field: 'meetingLongitude', code: 'required' });
    expect(error({ ...base, meetingLatitude: 95, meetingLongitude: 1 })).toEqual({ field: 'meetingLatitude', code: 'invalid' });
    expect(error({ ...base, distanceKm: -1 })).toEqual({ field: 'distanceKm', code: 'invalid' });
    expect(error({ ...base, distanceKm: 5000 })).toEqual({ field: 'distanceKm', code: 'too_many' });
    expect(error({ ...base, elevationGainM: 1.5 })).toEqual({ field: 'elevationGainM', code: 'invalid' });
    expect(error({ ...base, level: 'pro' })).toEqual({ field: 'level', code: 'invalid' });
    expect(error({ ...base, maxParticipants: 0 })).toEqual({ field: 'maxParticipants', code: 'invalid' });
    expect(error({ ...base, visibility: 'group' })).toEqual({ field: 'visibility', code: 'invalid' });
    expect(error({ ...base, stravaUrl: 'javascript:alert(1)' })).toEqual({ field: 'stravaUrl', code: 'invalid' });
    expect(error({ ...base, groupId: 'nope' })).toEqual({ field: 'groupId', code: 'invalid' });
    expect(error({ ...base, description: 'x'.repeat(5001) })).toEqual({ field: 'description', code: 'too_long' });
  });
});

describe('time zones', () => {
  it('knows IANA zones', () => {
    expect(isValidTimeZone('Europe/Madrid')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Europe/Nowhere')).toBe(false);
    expect(isValidTimeZone(42)).toBe(false);
  });

  it('turns wall-clock time into the right instant (winter, summer and Canarias)', () => {
    expect(localDateTimeToInstant('2026-12-05', '09:30', 'Europe/Madrid')?.toISOString()).toBe('2026-12-05T08:30:00.000Z');
    expect(localDateTimeToInstant('2026-07-05', '09:30', 'Europe/Madrid')?.toISOString()).toBe('2026-07-05T07:30:00.000Z');
    expect(localDateTimeToInstant('2026-07-05', '09:30', 'Atlantic/Canary')?.toISOString()).toBe('2026-07-05T08:30:00.000Z');
    // Spring-forward gap (02:30 does not exist on 2026-03-29 in Madrid) → moved forward.
    expect(localDateTimeToInstant('2026-03-29', '02:30', 'Europe/Madrid')?.toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(localDateTimeToInstant('2026-02-30', '09:00', 'Europe/Madrid')).toBeNull();
    expect(localDateTimeToInstant('2026-12-05', '25:00', 'Europe/Madrid')).toBeNull();
  });
});

describe('attendance window and start', () => {
  const starts = new Date('2026-12-05T08:30:00Z');
  it('opens 2 h before the start and closes 24 h after the (real) start', () => {
    expect(isAttendanceWindowOpen(starts, null, new Date('2026-12-05T06:00:00Z'))).toBe(false);
    expect(isAttendanceWindowOpen(starts, null, new Date('2026-12-05T06:31:00Z'))).toBe(true);
    expect(isAttendanceWindowOpen(starts, null, new Date('2026-12-06T08:31:00Z'))).toBe(false);
    expect(isAttendanceWindowOpen(starts, new Date('2026-12-05T10:00:00Z'), new Date('2026-12-06T09:00:00Z'))).toBe(true);
    expect(canStartMeetupAt(starts, new Date('2026-12-05T06:00:00Z'))).toBe(false);
    expect(canStartMeetupAt(starts, new Date('2026-12-05T07:00:00Z'))).toBe(true);
  });
});

describe('small parsers and constants', () => {
  it('cancellation reason: required, 3–500', () => {
    expect(parseCancellationReason('  ')).toMatchObject({ ok: false, field: 'reason', code: 'required' });
    expect(parseCancellationReason('no')).toMatchObject({ ok: false, code: 'too_short' });
    expect(parseCancellationReason('x'.repeat(501))).toMatchObject({ ok: false, code: 'too_long' });
    expect(parseCancellationReason(' Lluvia ')).toEqual({ ok: true, value: 'Lluvia' });
  });

  it('comment content and guest name', () => {
    expect(parseCommentContent('')).toMatchObject({ ok: false, field: 'content', code: 'required' });
    expect(parseCommentContent('x'.repeat(MEETUP_COMMENT_MAX_LENGTH + 1))).toMatchObject({ ok: false, code: 'too_long' });
    expect(parseGuestName('  Luis   P. ')).toEqual({ ok: true, value: 'Luis P.' });
    expect(parseGuestName(3)).toMatchObject({ ok: false, field: 'name' });
  });

  it('slugs, statuses and notification types', () => {
    expect(slugifyMeetupTitle('¡Subida al Galiñeiro!')).toBe('subida-al-galineiro');
    expect(slugifyMeetupTitle('***')).toBe('meetup');
    expect(PARTICIPANT_STATUSES).toEqual(['signed_up', 'waitlisted']);
    for (const t of [
      'meetup_participant_joined',
      'meetup_waitlist_promoted',
      'meetup_updated',
      'meetup_cancelled',
      'meetup_reactivated',
      'meetup_comment',
    ]) {
      expect(NOTIFICATION_TYPES).toContain(t);
    }
  });
});
