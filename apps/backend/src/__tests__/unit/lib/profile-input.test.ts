import { describe, expect, it } from 'vitest';
import {
  parseProfileBio,
  parseProfileName,
  parseProfilePayload,
  parseProfileSports,
} from '@rutamigo/config';

const running = { sport: 'running', level: 'intermediate', disciplines: ['road'], paceSecPerKm: 330 };
const trekking = { sport: 'trekking', level: 'beginner', disciplines: ['hiking'] };
const cycling = { sport: 'cycling', level: 'advanced', disciplines: ['road', 'e_mtb'] };

describe('parseProfileName', () => {
  it('trims and collapses spaces', () => {
    expect(parseProfileName('  Ana   García ')).toEqual({ ok: true, value: 'Ana García' });
  });

  it('rejects missing, too short and too long names', () => {
    expect(parseProfileName(undefined)).toMatchObject({ ok: false, code: 'required' });
    expect(parseProfileName('   ')).toMatchObject({ ok: false, code: 'required' });
    expect(parseProfileName('A')).toMatchObject({ ok: false, code: 'too_short' });
    expect(parseProfileName('x'.repeat(81))).toMatchObject({ ok: false, code: 'too_long' });
  });
});

describe('parseProfileBio', () => {
  it('turns empty text into null and caps the length', () => {
    expect(parseProfileBio('  ')).toEqual({ ok: true, value: null });
    expect(parseProfileBio(null)).toEqual({ ok: true, value: null });
    expect(parseProfileBio('x'.repeat(501))).toMatchObject({ ok: false, code: 'too_long' });
  });
});

describe('parseProfileSports', () => {
  it('makes the first sport primary when none is marked', () => {
    const result = parseProfileSports([running, trekking]);
    expect(result.ok && result.value.map((s) => s.isPrimary)).toEqual([true, false]);
  });

  it('never stores a pace for duration sports', () => {
    const result = parseProfileSports([{ ...trekking, paceSecPerKm: 600 }]);
    expect(result.ok && result.value[0].paceSecPerKm).toBeNull();
  });

  it('deduplicates disciplines and defaults them to an empty list', () => {
    const result = parseProfileSports([
      { ...running, disciplines: ['road', 'road'] },
      { sport: 'trail', level: 'advanced' },
    ]);
    expect(result.ok && result.value.map((s) => s.disciplines)).toEqual([['road'], []]);
  });

  it('rejects empty lists, unknown sports, repeats and two primaries', () => {
    expect(parseProfileSports([])).toMatchObject({ ok: false, code: 'required' });
    expect(parseProfileSports([{ ...running, sport: 'swimming' }])).toMatchObject({
      ok: false,
      code: 'invalid',
      index: 0,
    });
    expect(parseProfileSports([running, running])).toMatchObject({
      ok: false,
      code: 'duplicate',
      index: 1,
    });
    expect(
      parseProfileSports([
        { ...running, isPrimary: true },
        { ...trekking, isPrimary: true },
      ])
    ).toMatchObject({ ok: false, code: 'primary' });
  });

  it('rejects disciplines of another sport, bad levels and impossible paces', () => {
    expect(parseProfileSports([{ ...running, disciplines: ['ultra'] }])).toMatchObject({
      code: 'invalid',
    });
    expect(parseProfileSports([{ ...running, level: 'elite' }])).toMatchObject({ code: 'invalid' });
    expect(parseProfileSports([{ ...running, paceSecPerKm: 60 }])).toMatchObject({ code: 'pace' });
    expect(parseProfileSports([{ ...running, paceSecPerKm: 330.5 }])).toMatchObject({
      code: 'pace',
    });
  });

  it('accepts cycling speeds a runner could never reach, inside the cycling range', () => {
    // 35 km/h ≈ 103 s/km: valid for cycling, impossible for running.
    const fast = parseProfileSports([{ ...cycling, paceSecPerKm: 103 }]);
    expect(fast.ok && fast.value[0]).toMatchObject({ paceSecPerKm: 103, disciplines: ['road', 'e_mtb'] });
    expect(parseProfileSports([{ ...running, paceSecPerKm: 103 }])).toMatchObject({ code: 'pace' });
    // 3 km/h = 1200 s/km is a walk, not a bike ride.
    expect(parseProfileSports([{ ...cycling, paceSecPerKm: 1200 }])).toMatchObject({ code: 'pace' });
  });

  it('stores no attributes by default and rejects unknown or meetup-only ones', () => {
    expect(parseProfileSports([cycling])).toMatchObject({ ok: true, value: [{ attributes: {} }] });
    expect(parseProfileSports([{ ...cycling, attributes: {} }])).toMatchObject({ ok: true });
    expect(parseProfileSports([{ ...cycling, attributes: { no_drop: true } }])).toMatchObject({
      ok: false,
      code: 'attributes',
      index: 0,
    });
    expect(parseProfileSports([{ ...cycling, attributes: { ebike: true } }])).toMatchObject({
      code: 'attributes',
    });
    expect(parseProfileSports([{ ...cycling, attributes: 'no_drop' }])).toMatchObject({
      code: 'attributes',
    });
  });

  it('allows every sport of the catalogue at once', () => {
    const all = parseProfileSports([running, trekking, cycling, { ...trekking, sport: 'trail', disciplines: [] }]);
    expect(all.ok && all.value).toHaveLength(4);
  });
});

describe('parseProfilePayload', () => {
  const complete = {
    name: 'Ana',
    municipalityId: '36057',
    sports: [running],
    acceptTerms: true,
  };

  it('requires name, town, sports and accepted terms on create', () => {
    expect(parseProfilePayload(complete, 'create')).toMatchObject({ ok: true });
    expect(parseProfilePayload({ ...complete, municipalityId: undefined }, 'create')).toMatchObject({
      field: 'municipalityId',
      code: 'required',
    });
    expect(parseProfilePayload({ ...complete, acceptTerms: false }, 'create')).toMatchObject({
      field: 'acceptTerms',
    });
  });

  it('only checks the fields present on update', () => {
    expect(parseProfilePayload({ locale: 'fr' }, 'update')).toEqual({
      ok: true,
      value: { locale: 'fr' },
    });
    expect(parseProfilePayload({}, 'update')).toEqual({ ok: true, value: {} });
    expect(parseProfilePayload({ locale: 'de' }, 'update')).toMatchObject({ field: 'locale' });
    expect(parseProfilePayload({ municipalityId: 'vigo' }, 'update')).toMatchObject({
      field: 'municipalityId',
      code: 'invalid',
    });
  });

  it('ignores unknown fields such as is_admin', () => {
    const result = parseProfilePayload({ is_admin: true, isAdmin: true, name: 'Ana' }, 'update');
    expect(result).toEqual({ ok: true, value: { name: 'Ana' } });
  });
});
