import { describe, expect, it } from 'vitest';
import {
  PACE_BOUNDS,
  SPORT_ATTRIBUTES,
  SPORT_SLUGS,
  getSportAttributes,
  hasPace,
  isValidPaceFor,
  paceToSpeedKmh,
  parseSpeed,
  parseSportAttributes,
  speedKmhToPace,
} from '@rutamigo/config';

describe('speed (cycling)', () => {
  it('converts km/h to s/km and back', () => {
    expect(speedKmhToPace(30)).toBe(120);
    expect(speedKmhToPace(25)).toBe(144);
    expect(paceToSpeedKmh(144)).toBe(25);
    expect(speedKmhToPace(0)).toBeNull();
    expect(speedKmhToPace(-5)).toBeNull();
  });

  it('parses what people type, with comma or dot', () => {
    expect(parseSpeed('cycling', '25')).toBe(144);
    expect(parseSpeed('cycling', '27,5')).toBe(131);
    expect(parseSpeed('cycling', '27.5')).toBe(131);
    expect(parseSpeed('cycling', 'fast')).toBeNull();
    expect(parseSpeed('cycling', '4')).toBeNull(); // 4 km/h = 900 s/km: below the cycling range
    expect(parseSpeed('cycling', '75')).toBeNull(); // 48 s/km: faster than 60 km/h
  });

  it('validates the pace range of each sport', () => {
    expect(isValidPaceFor('cycling', 90)).toBe(true);
    expect(isValidPaceFor('running', 90)).toBe(false);
    expect(isValidPaceFor('running', 330)).toBe(true);
    expect(isValidPaceFor('cycling', 1000)).toBe(false);
  });

  it('keeps every per-sport range inside the database envelope (60–1200 s/km)', () => {
    for (const sport of SPORT_SLUGS) {
      expect(PACE_BOUNDS[sport].min).toBeGreaterThanOrEqual(60);
      expect(PACE_BOUNDS[sport].max).toBeLessThanOrEqual(1200);
    }
  });

  it('stores a pace for pace and speed sports only', () => {
    expect(hasPace('running')).toBe(true);
    expect(hasPace('cycling')).toBe(true);
    expect(hasPace('trekking')).toBe(false);
  });
});

describe('parseSportAttributes', () => {
  it('treats missing answers as none', () => {
    expect(parseSportAttributes('cycling', 'meetup', undefined)).toEqual({});
    expect(parseSportAttributes('cycling', 'meetup', null)).toEqual({});
  });

  it('accepts answers of the right scope', () => {
    expect(parseSportAttributes('cycling', 'meetup', { no_drop: true })).toEqual({ no_drop: true });
    expect(parseSportAttributes('trekking', 'meetup', { dog_friendly: false, circular: true })).toEqual({
      dog_friendly: false,
      circular: true,
    });
  });

  it('drops null answers so a form can clear them', () => {
    expect(parseSportAttributes('trekking', 'meetup', { dog_friendly: null, circular: true })).toEqual({
      circular: true,
    });
  });

  it('rejects unknown keys, another scope, another sport and wrong values', () => {
    expect(parseSportAttributes('cycling', 'meetup', { colour: 'red' })).toBeNull();
    expect(parseSportAttributes('cycling', 'profile', { no_drop: true })).toBeNull();
    expect(parseSportAttributes('cycling', 'profile', { ebike: true })).toBeNull();
    expect(parseSportAttributes('running', 'meetup', { no_drop: true })).toBeNull();
    expect(parseSportAttributes('cycling', 'meetup', { no_drop: 'true' })).toBeNull();
    expect(parseSportAttributes('cycling', 'meetup', ['no_drop'])).toBeNull();
    expect(parseSportAttributes('cycling', 'meetup', 'no_drop')).toBeNull();
  });

  it('declares unique keys with options per sport', () => {
    for (const sport of SPORT_SLUGS) {
      const keys = SPORT_ATTRIBUTES[sport].map((a) => a.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const attr of SPORT_ATTRIBUTES[sport]) {
        expect(attr.key).toMatch(/^[a-z_]+$/);
        if (attr.type === 'enum') expect(attr.options.length).toBeGreaterThan(1);
      }
    }
    expect(getSportAttributes('cycling', 'profile')).toEqual([]);
    expect(getSportAttributes('cycling', 'meetup').map((a) => a.key)).toEqual(['no_drop']);
  });
});
