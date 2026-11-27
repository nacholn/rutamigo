import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  boundingBox,
  formatPace,
  getMeetupSeatsLeft,
  hasFewMeetupSeatsLeft,
  haversineKm,
  isMeetupFull,
  isMunicipalityId,
  isProvinceCode,
  isValidPace,
  normalizeSearch,
  paceToSpeedKmh,
  parseDisciplines,
  parseMaxMeetupParticipants,
  parsePace,
  SPORT_DISCIPLINES,
  SPORT_PRIMARY_METRIC,
  SPORT_SLUGS,
} from '@rutamigo/config';

const DATA = path.resolve(__dirname, '../../../../data');

describe('normalizeSearch', () => {
  it('drops accents and case, collapses punctuation', () => {
    expect(normalizeSearch('Alcalá de Henares')).toBe('alcala de henares');
    expect(normalizeSearch("L'Hospitalet de Llobregat")).toBe('l hospitalet de llobregat');
    expect(normalizeSearch('  Vitoria-Gasteiz ')).toBe('vitoria gasteiz');
    expect(normalizeSearch('A Coruña')).toBe('a coruna');
  });

  it('matches the search_name seeded for every municipality', () => {
    const csv = readFileSync(path.join(DATA, 'municipalities.csv'), 'utf8');
    const lines = csv.trim().split(/\r?\n/).slice(1);
    expect(lines.length).toBe(8132);
    const mismatches = lines
      .map((line) => {
        // id,name,search_name,... — name may be quoted when it contains a comma.
        const m = line.match(/^(\d{5}),("(?:[^"]|"")*"|[^,]*),([^,]*),/);
        if (!m) return line;
        const name = m[2].startsWith('"') ? m[2].slice(1, -1).replace(/""/g, '"') : m[2];
        return normalizeSearch(name) === m[3] ? null : line;
      })
      .filter(Boolean);
    expect(mismatches).toEqual([]);
  });

  it('is the same function the build script uses', () => {
    const script = readFileSync(path.resolve(DATA, '../../../scripts/build-municipalities.mjs'), 'utf8');
    const body = (src: string) =>
      src
        .match(/function normalizeSearch\([^)]*\)[^{]*\{([\s\S]*?)\n\}/)?.[1]
        .replace(/\s+/g, '') ?? '';
    const config = readFileSync(
      path.resolve(DATA, '../../../packages/config/src/municipalities.ts'),
      'utf8'
    );
    expect(body(script)).not.toBe('');
    expect(body(script)).toBe(body(config));
  });
});

describe('municipality ids and geo', () => {
  it('validates INE codes', () => {
    expect(isMunicipalityId('36057')).toBe(true);
    expect(isMunicipalityId('3605')).toBe(false);
    expect(isMunicipalityId(36057)).toBe(false);
    expect(isProvinceCode('36')).toBe(true);
    expect(isProvinceCode('00')).toBe(false);
    expect(isProvinceCode('53')).toBe(false);
  });

  it('measures distances and builds a box that contains the radius', () => {
    const vigo = { latitude: 42.2314, longitude: -8.7124 };
    const pontevedra = { latitude: 42.431, longitude: -8.6444 };
    const d = haversineKm(vigo, pontevedra);
    expect(d).toBeGreaterThan(20);
    expect(d).toBeLessThan(25);
    const box = boundingBox(vigo, d + 1);
    expect(pontevedra.latitude).toBeLessThan(box.maxLatitude);
    expect(pontevedra.longitude).toBeGreaterThan(box.minLongitude);
    expect(pontevedra.longitude).toBeLessThan(box.maxLongitude);
  });
});

describe('sports catalogue', () => {
  // sports.json is the initial migration's seed; later sports come in sports-<slug>.json files
  // seeded by their own migrations (an applied migration's data is never edited).
  type SeedSport = {
    slug: string;
    primary_metric: string;
    name: Record<string, string>;
    disciplines: { slug: string; name: Record<string, string> }[];
  };
  const seedFiles = [
    'sports.json',
    ...readdirSync(DATA)
      .filter((f) => /^sports-[a-z_]+\.json$/.test(f))
      .sort(),
  ];
  const seed = seedFiles.flatMap(
    (f) => JSON.parse(readFileSync(path.join(DATA, f), 'utf8')) as SeedSport[]
  );

  it('seeds exactly the sports and disciplines @rutamigo/config knows', () => {
    expect(seed.map((s) => s.slug).sort()).toEqual([...SPORT_SLUGS].sort());
    for (const sport of seed) {
      const slug = sport.slug as (typeof SPORT_SLUGS)[number];
      expect(sport.disciplines.map((d) => d.slug)).toEqual([...SPORT_DISCIPLINES[slug]]);
      expect(sport.primary_metric).toBe(SPORT_PRIMARY_METRIC[slug]);
    }
  });

  it('translates every sport and discipline into es, en and fr', () => {
    for (const sport of seed) {
      for (const item of [sport, ...sport.disciplines]) {
        expect(Object.keys(item.name).sort()).toEqual(['en', 'es', 'fr']);
      }
    }
  });

  it('seeds every later sport from a migration', () => {
    const migrations = readdirSync(path.resolve(DATA, '../migrations'))
      .map((f) => readFileSync(path.resolve(DATA, '../migrations', f), 'utf8'))
      .join('\n');
    for (const f of seedFiles.slice(1)) expect(migrations).toContain(`'${f}'`);
  });

  it('accepts only the disciplines of the given sport', () => {
    expect(parseDisciplines('trail', ['ultra', 'ultra', 'vertical'])).toEqual(['ultra', 'vertical']);
    expect(parseDisciplines('running', ['ultra'])).toBeNull();
    expect(parseDisciplines('running', 'road')).toBeNull();
  });
});

describe('pace', () => {
  it('formats and parses min/km', () => {
    expect(formatPace(330)).toBe('5:30');
    expect(formatPace(245)).toBe('4:05');
    expect(parsePace('5:30')).toBe(330);
    expect(parsePace("4'05")).toBe(245);
    expect(parsePace('5:75')).toBeNull();
    expect(parsePace('0:59')).toBeNull();
    expect(parsePace('fast')).toBeNull();
  });

  it('validates the stored range and converts to km/h', () => {
    expect(isValidPace(120)).toBe(true);
    expect(isValidPace(1201)).toBe(false);
    expect(isValidPace(300.5)).toBe(false);
    expect(paceToSpeedKmh(300)).toBe(12);
  });
});

describe('meetup capacity', () => {
  it('knows when a meetup is full or almost full', () => {
    expect(isMeetupFull(10, 10)).toBe(true);
    expect(isMeetupFull(10, null)).toBe(false);
    expect(getMeetupSeatsLeft(12, 10)).toBe(0);
    expect(getMeetupSeatsLeft(3, undefined)).toBeNull();
    expect(hasFewMeetupSeatsLeft(41, 49)).toBe(true);
    expect(hasFewMeetupSeatsLeft(49, 49)).toBe(false);
  });

  it('validates the admin-entered cap', () => {
    expect(parseMaxMeetupParticipants('25')).toBe(25);
    expect(parseMaxMeetupParticipants(0)).toBeNull();
    expect(parseMaxMeetupParticipants(2.5)).toBeNull();
    expect(parseMaxMeetupParticipants('')).toBeNull();
  });
});
