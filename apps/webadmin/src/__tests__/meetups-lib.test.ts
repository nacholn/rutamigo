import { describe, expect, it } from 'vitest';
import type { AdminMeetupDetail } from '@rutamigo/config';
import { instantToLocal, meetupErrorFromDetails, meetupFormChanges, meetupToForm, meetupsQuery, seatsLabel } from '@/lib/meetups';

const cycling = {
  id: 'm1',
  slug: 'grupeta-m1',
  sport: 'cycling',
  discipline: null,
  title: 'Grupeta',
  startsAt: '2030-01-10T08:00:00.000Z',
  timezone: 'Atlantic/Canary',
  municipality: { id: '35016', name: 'Las Palmas', provinceName: 'Las Palmas' },
  paceMinSecPerKm: 120,
  paceMaxSecPerKm: 144,
  distanceKm: 60,
  elevationGainM: 800,
  estimatedMinutes: null,
  level: null,
  maxParticipants: null,
  visibility: 'public',
  description: null,
  meetingPointName: null,
  instagramUrl: null,
  facebookUrl: null,
  stravaUrl: null,
} as unknown as AdminMeetupDetail;

describe('admin meetups helpers', () => {
  it('reads the clock in the meetup zone', () => {
    expect(instantToLocal('2030-01-10T08:00:00.000Z', 'Atlantic/Canary')).toEqual({ date: '2030-01-10', time: '08:00' });
    expect(instantToLocal('2030-07-10T08:00:00.000Z', 'Europe/Madrid')).toEqual({ date: '2030-07-10', time: '10:00' });
  });

  it('speed sports edit km/h and send s/km', () => {
    const form = meetupToForm(cycling);
    expect(form.paceFast).toBe('30');
    expect(form.paceSlow).toBe('25');
    const diff = meetupFormChanges(form, { ...form, paceFast: '32,5' }, cycling);
    expect(diff).toEqual({ ok: true, body: { paceMinSecPerKm: 111, paceMaxSecPerKm: 144 } });
  });

  it('reports unreadable values before sending', () => {
    const form = meetupToForm(cycling);
    expect(meetupFormChanges(form, { ...form, distanceKm: 'mucho' }, cycling)).toMatchObject({ ok: false, field: 'distanceKm' });
    expect(meetupFormChanges(form, { ...form, municipality: null }, cycling)).toMatchObject({ ok: false, field: 'municipalityId' });
    expect(meetupFormChanges(form, form, cycling)).toEqual({ ok: true, body: {} });
  });

  it('builds the query, seats and error messages', () => {
    expect(meetupsQuery({ search: '', sport: '', status: '', when: 'all', offset: 25 })).toBe('limit=25&offset=25&when=all');
    expect(seatsLabel({ signedUp: 7, guests: 0, capacity: null, waitlisted: 2 })).toBe('7 apuntados · 2 en espera');
    expect(meetupErrorFromDetails({ reason: 'meetup_in_past' }, 'x').message).toMatch(/ya ha pasado/);
    expect(meetupErrorFromDetails({ field: 'title', code: 'required' }, 'x')).toEqual({ field: 'title', message: 'El título es obligatorio.' });
    expect(meetupErrorFromDetails(undefined, 'Error')).toEqual({ field: null, message: 'Error' });
  });
});
