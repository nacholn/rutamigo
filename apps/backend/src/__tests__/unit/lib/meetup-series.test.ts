import { describe, expect, it } from 'vitest';
import {
  SERIES_DEFAULT_HORIZON_DAYS,
  addDays,
  describeRule,
  isOccurrenceDate,
  isoWeekday,
  localDateInZone,
  nextOccurrences,
  parseSeriesEndsOn,
  parseSeriesPayload,
  parseSeriesRecurrence,
  parseSeriesTemplate,
  type MeetupSeriesRule,
} from '@rutamigo/config';

const rule = (overrides: Partial<MeetupSeriesRule> = {}): MeetupSeriesRule => ({
  frequency: 'weekly',
  intervalWeeks: 1,
  weekdays: [2],
  localTime: '19:00',
  timezone: 'Europe/Madrid',
  startsOn: '2026-12-01',
  endsOn: null,
  ...overrides,
});
const dates = (r: MeetupSeriesRule, from: string, to: string) => nextOccurrences(r, from, to).map((o) => o.occurrenceDate);

describe('date helpers', () => {
  it('computes ISO weekdays and adds days across months and years', () => {
    expect(isoWeekday('2026-11-30')).toBe(1);
    expect(isoWeekday('2026-12-01')).toBe(2);
    expect(isoWeekday('2026-10-25')).toBe(7);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(() => addDays('2026-02-30', 1)).toThrow();
  });

  it('gives the local date in a zone', () => {
    expect(localDateInZone(new Date('2026-12-01T23:30:00Z'), 'Europe/Madrid')).toBe('2026-12-02');
    expect(localDateInZone(new Date('2026-12-01T23:30:00Z'), 'UTC')).toBe('2026-12-01');
  });
});

describe('nextOccurrences', () => {
  it('weekly on one weekday, at the local time in winter (UTC+1)', () => {
    const occ = nextOccurrences(rule(), '2026-12-01', '2026-12-21');
    expect(occ).toEqual([
      { occurrenceDate: '2026-12-01', startsAt: '2026-12-01T18:00:00.000Z' },
      { occurrenceDate: '2026-12-08', startsAt: '2026-12-08T18:00:00.000Z' },
      { occurrenceDate: '2026-12-15', startsAt: '2026-12-15T18:00:00.000Z' },
    ]);
  });

  it('several weekdays, in order', () => {
    expect(dates(rule({ weekdays: [2, 4, 7] }), '2026-12-01', '2026-12-08')).toEqual([
      '2026-12-01',
      '2026-12-03',
      '2026-12-06',
      '2026-12-08',
    ]);
  });

  it('every 2 weeks anchored on the ISO week of startsOn (not on the window start)', () => {
    // startsOn Thursday 2026-12-03 → its week (Mon 11-30) is "on": Tue 12-01 is before startsOn.
    const r = rule({ weekdays: [2, 4], intervalWeeks: 2, startsOn: '2026-12-03' });
    expect(dates(r, '2026-11-24', '2027-01-05')).toEqual(['2026-12-03', '2026-12-15', '2026-12-17', '2026-12-29', '2026-12-31']);
    // Same series asked from a later window keeps the same phase.
    expect(dates(r, '2026-12-21', '2027-01-05')).toEqual(['2026-12-29', '2026-12-31']);
    expect(isOccurrenceDate(r, '2026-12-08')).toBe(false);
    expect(isOccurrenceDate(rule({ intervalWeeks: 4 }), '2026-12-29')).toBe(true);
    expect(isOccurrenceDate(rule({ intervalWeeks: 4 }), '2026-12-22')).toBe(false);
  });

  it('honours endsOn (inclusive) and startsOn', () => {
    const r = rule({ endsOn: '2026-12-15' });
    expect(dates(r, '2026-11-01', '2027-01-31')).toEqual(['2026-12-01', '2026-12-08', '2026-12-15']);
    expect(dates(rule(), '2026-11-01', '2026-11-30')).toEqual([]);
    expect(dates(rule(), '2026-12-10', '2026-12-01')).toEqual([]);
  });

  it('keeps the wall-clock time across the spring-forward change (Europe/Madrid)', () => {
    const r = rule({ weekdays: [7], localTime: '09:00', startsOn: '2027-03-21' });
    expect(nextOccurrences(r, '2027-03-21', '2027-04-04').map((o) => o.startsAt)).toEqual([
      '2027-03-21T08:00:00.000Z', // CET, UTC+1
      '2027-03-28T07:00:00.000Z', // DST day, CEST, UTC+2
      '2027-04-04T07:00:00.000Z',
    ]);
  });

  it('keeps the wall-clock time across the fall-back change (Europe/Madrid)', () => {
    const r = rule({ weekdays: [7], localTime: '09:00', startsOn: '2026-10-18' });
    expect(nextOccurrences(r, '2026-10-18', '2026-11-01').map((o) => o.startsAt)).toEqual([
      '2026-10-18T07:00:00.000Z', // CEST
      '2026-10-25T08:00:00.000Z', // DST ends that day: CET
      '2026-11-01T08:00:00.000Z',
    ]);
  });

  it('moves a time that does not exist on the spring-forward day forward by the gap', () => {
    const r = rule({ weekdays: [7], localTime: '02:30', startsOn: '2027-03-21' });
    const occ = nextOccurrences(r, '2027-03-21', '2027-04-04');
    expect(occ.map((o) => o.startsAt)).toEqual([
      '2027-03-21T01:30:00.000Z', // 02:30 CET
      '2027-03-28T01:30:00.000Z', // 02:30 does not exist → 03:30 CEST
      '2027-04-04T00:30:00.000Z', // 02:30 CEST
    ]);
    expect(occ[1].occurrenceDate).toBe('2027-03-28');
  });

  it('takes the second 02:30 on the fall-back day (ambiguous time)', () => {
    const r = rule({ weekdays: [7], localTime: '02:30', startsOn: '2026-10-25' });
    expect(nextOccurrences(r, '2026-10-25', '2026-10-25')[0].startsAt).toBe('2026-10-25T01:30:00.000Z');
  });

  it('filters occurrences that already started with `after`', () => {
    const r = rule({ weekdays: [2] });
    const after = new Date('2026-12-01T18:00:00Z');
    expect(nextOccurrences(r, '2026-12-01', '2026-12-08', { after }).map((o) => o.occurrenceDate)).toEqual(['2026-12-08']);
    const before = new Date('2026-12-01T17:59:00Z');
    expect(nextOccurrences(r, '2026-12-01', '2026-12-08', { after: before })).toHaveLength(2);
  });

  it('uses the series timezone, not UTC', () => {
    const r = rule({ timezone: 'Atlantic/Canary', localTime: '19:00' });
    expect(nextOccurrences(r, '2026-12-01', '2026-12-01')[0].startsAt).toBe('2026-12-01T19:00:00.000Z');
  });
});

describe('describeRule', () => {
  it('returns plain data for the UI', () => {
    expect(describeRule(rule({ weekdays: [4, 2], intervalWeeks: 2, localTime: '19:00:00' }))).toEqual({
      frequency: 'weekly',
      intervalWeeks: 2,
      everyWeek: false,
      weekdays: [2, 4],
      localTime: '19:00',
      timezone: 'Europe/Madrid',
      startsOn: '2026-12-01',
      endsOn: null,
    });
  });
});

const NOW = new Date('2026-12-01T10:00:00Z');
const template = { sport: 'trail', title: 'Trail de los martes', municipalityId: '36057', distanceKm: 12, elevationGainM: 400 };
const recurrence = { weekdays: [2, 4], localTime: '19:00', startsOn: '2026-12-01' };
const GROUP = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const err = (r: { ok: boolean; field?: string; code?: string }) => (r.ok ? null : { field: r.field, code: r.code });

describe('parseSeriesPayload', () => {
  it('accepts a valid series with defaults', () => {
    const r = parseSeriesPayload({ groupId: GROUP.toUpperCase(), template, recurrence }, { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.groupId).toBe(GROUP);
    expect(r.value.template).toMatchObject({ sport: 'trail', title: 'Trail de los martes', distanceKm: 12 });
    expect(r.value.template).not.toHaveProperty('startsAt');
    expect(r.value.recurrence).toEqual({
      frequency: 'weekly',
      intervalWeeks: 1,
      weekdays: [2, 4],
      localTime: '19:00',
      timezone: 'Europe/Madrid',
      startsOn: '2026-12-01',
      endsOn: null,
      horizonDays: SERIES_DEFAULT_HORIZON_DAYS,
    });
  });

  it('needs a group', () => {
    expect(err(parseSeriesPayload({ template, recurrence }, { now: NOW }))).toEqual({ field: 'groupId', code: 'required' });
    expect(err(parseSeriesPayload({ groupId: 'x', template, recurrence }, { now: NOW }))).toEqual({ field: 'groupId', code: 'invalid' });
  });

  it('validates the template with the meetup rules', () => {
    const p = (t: unknown) => err(parseSeriesPayload({ groupId: GROUP, template: t, recurrence }, { now: NOW }));
    expect(p(undefined)).toEqual({ field: 'template', code: 'required' });
    expect(p({ ...template, sport: 'chess' })).toEqual({ field: 'sport', code: 'invalid' });
    expect(p({ ...template, discipline: 'road' })).toEqual({ field: 'discipline', code: 'mismatch' });
    expect(p({ ...template, title: 'ab' })).toEqual({ field: 'title', code: 'too_short' });
    expect(p({ ...template, elevationGainM: undefined })).toEqual({ field: 'elevationGainM', code: 'required' });
    expect(p({ ...template, paceMinSecPerKm: 500, paceMaxSecPerKm: 400 })).toEqual({ field: 'paceMaxSecPerKm', code: 'range' });
    expect(p({ ...template, maxParticipants: 0 })).toEqual({ field: 'maxParticipants', code: 'invalid' });
    expect(p({ ...template, visibility: 'secret' })).toEqual({ field: 'visibility', code: 'invalid' });
  });

  it('ignores startsAt / timezone / groupId inside the template', () => {
    const r = parseSeriesTemplate({ ...template, startsAt: 'nope', timezone: 'Mars/Base', groupId: 'x' });
    expect(r.ok).toBe(true);
  });

  it('validates every recurrence field', () => {
    const p = (extra: Record<string, unknown>) => err(parseSeriesRecurrence({ ...recurrence, ...extra }, { now: NOW }));
    expect(err(parseSeriesRecurrence(undefined, { now: NOW }))).toEqual({ field: 'recurrence', code: 'required' });
    expect(p({ frequency: 'daily' })).toEqual({ field: 'frequency', code: 'invalid' });
    expect(p({ intervalWeeks: 0 })).toEqual({ field: 'intervalWeeks', code: 'out_of_range' });
    expect(p({ intervalWeeks: 5 })).toEqual({ field: 'intervalWeeks', code: 'out_of_range' });
    expect(p({ intervalWeeks: 1.5 })).toEqual({ field: 'intervalWeeks', code: 'invalid' });
    expect(p({ weekdays: [] })).toEqual({ field: 'weekdays', code: 'required' });
    expect(p({ weekdays: undefined })).toEqual({ field: 'weekdays', code: 'required' });
    expect(p({ weekdays: [0] })).toEqual({ field: 'weekdays', code: 'invalid' });
    expect(p({ weekdays: [8] })).toEqual({ field: 'weekdays', code: 'invalid' });
    expect(p({ weekdays: '2' })).toEqual({ field: 'weekdays', code: 'invalid' });
    expect(p({ localTime: undefined })).toEqual({ field: 'localTime', code: 'required' });
    expect(p({ localTime: '24:00' })).toEqual({ field: 'localTime', code: 'invalid' });
    expect(p({ localTime: '7:00' })).toEqual({ field: 'localTime', code: 'invalid' });
    expect(p({ timezone: 'Mars/Olympus' })).toEqual({ field: 'timezone', code: 'invalid' });
    expect(p({ startsOn: undefined })).toEqual({ field: 'startsOn', code: 'required' });
    expect(p({ startsOn: '2026-02-30' })).toEqual({ field: 'startsOn', code: 'invalid' });
    expect(p({ startsOn: '2026-11-30' })).toEqual({ field: 'startsOn', code: 'past' });
    expect(p({ startsOn: '2028-12-01' })).toEqual({ field: 'startsOn', code: 'too_far' });
    expect(p({ endsOn: '2026-11-30', startsOn: '2026-12-01' })).toEqual({ field: 'endsOn', code: 'range' });
    expect(p({ endsOn: 'soon' })).toEqual({ field: 'endsOn', code: 'invalid' });
    expect(p({ horizonDays: 6 })).toEqual({ field: 'horizonDays', code: 'out_of_range' });
    expect(p({ horizonDays: 61 })).toEqual({ field: 'horizonDays', code: 'out_of_range' });
  });

  it('dedupes and sorts weekdays, keeps HH:MM, allows an old startsOn on edits', () => {
    const r = parseSeriesRecurrence({ ...recurrence, weekdays: [7, 2, 2], localTime: '07:05:00' }, { now: NOW });
    expect(r.ok && r.value.weekdays).toEqual([2, 7]);
    expect(r.ok && r.value.localTime).toBe('07:05');
    const edit = parseSeriesRecurrence(
      { ...recurrence, startsOn: '2026-10-01', endsOn: '2026-11-01' },
      { now: NOW, requireFutureStart: false, requireFutureEnd: false }
    );
    expect(edit.ok).toBe(true);
    expect(err(parseSeriesRecurrence({ ...recurrence, startsOn: '2026-10-01', endsOn: '2026-11-01' }, { now: NOW, requireFutureStart: false }))).toEqual({
      field: 'endsOn',
      code: 'past',
    });
  });

  it('"today" is the series zone date', () => {
    // 23:30 UTC on Nov 30 is already Dec 1 in Madrid.
    const late = new Date('2026-11-30T23:30:00Z');
    expect(parseSeriesRecurrence(recurrence, { now: late }).ok).toBe(true);
    expect(err(parseSeriesRecurrence({ ...recurrence, timezone: 'UTC' }, { now: new Date('2026-12-02T00:30:00Z') }))).toEqual({
      field: 'startsOn',
      code: 'past',
    });
  });
});

describe('parseSeriesEndsOn', () => {
  const opts = { now: NOW, timezone: 'Europe/Madrid', startsOn: '2026-12-01' };
  it('needs a real date, not in the past, not before the start', () => {
    expect(parseSeriesEndsOn('2026-12-01', opts)).toEqual({ ok: true, value: '2026-12-01' });
    expect(err(parseSeriesEndsOn(undefined, opts))).toEqual({ field: 'endsOn', code: 'required' });
    expect(err(parseSeriesEndsOn('2026-13-01', opts))).toEqual({ field: 'endsOn', code: 'invalid' });
    expect(err(parseSeriesEndsOn('2026-11-30', opts))).toEqual({ field: 'endsOn', code: 'past' });
    expect(err(parseSeriesEndsOn('2026-12-02', { ...opts, startsOn: '2026-12-10' }))).toEqual({ field: 'endsOn', code: 'range' });
  });
});
