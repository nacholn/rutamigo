import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SPORT_ATTRIBUTES, SPORT_DISCIPLINES, SPORT_SLUGS, SUPPORTED_LOCALES } from '@rutamigo/config';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { MUNICIPALITY_COUNT } from '@/components/home/Facts';
import { safeReturnUrl, stripLocale, switchLocalePath } from '@/lib/utils';

const MESSAGES: Record<string, unknown> = { es, en, fr };

/** 'a.b.c' paths of every leaf string. */
function keys(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('translations', () => {
  it('has one messages file per supported locale with the same keys', () => {
    expect(Object.keys(MESSAGES).sort()).toEqual([...SUPPORTED_LOCALES].sort());
    const reference = keys(es).sort();
    for (const locale of SUPPORTED_LOCALES) {
      expect(keys(MESSAGES[locale]).sort(), locale).toEqual(reference);
    }
  });

  it('names every sport and discipline of the catalogue', () => {
    const disciplines = es.sports.disciplines as Record<string, Record<string, string>>;
    for (const sport of SPORT_SLUGS) {
      expect(es.sports[sport].name).toBeTruthy();
      for (const d of SPORT_DISCIPLINES[sport]) {
        expect(disciplines[sport]?.[d], `${sport}.${d}`).toBeTruthy();
      }
    }
  });

  it('labels every sport attribute and option', () => {
    const labels = es.sports.attributes as Record<string, Record<string, unknown>>;
    for (const sport of SPORT_SLUGS) {
      for (const attr of SPORT_ATTRIBUTES[sport]) {
        expect(labels[sport]?.[attr.key], `${sport}.${attr.key}`).toBeTruthy();
        if (attr.type === 'enum') {
          const options = labels[sport]?.[`${attr.key}_options`] as Record<string, string> | undefined;
          for (const option of attr.options) {
            expect(options?.[option], `${sport}.${attr.key}.${option}`).toBeTruthy();
          }
        }
      }
    }
  });
});

describe('facts', () => {
  it('shows the real number of seeded municipalities', () => {
    const csv = readFileSync(
      path.resolve(__dirname, '../../../backend/data/municipalities.csv'),
      'utf8'
    );
    expect(csv.trim().split(/\r?\n/).length - 1).toBe(MUNICIPALITY_COUNT);
  });
});

describe('utils', () => {
  it('switches and strips the locale prefix', () => {
    expect(switchLocalePath('/es/private/profile', 'fr')).toBe('/fr/private/profile');
    expect(switchLocalePath('/', 'en')).toBe('/en');
    expect(stripLocale('/fr/private')).toBe('/private');
  });

  it('only allows same-site return URLs', () => {
    expect(safeReturnUrl('/es/private', '/es')).toBe('/es/private');
    expect(safeReturnUrl('//evil.com', '/es')).toBe('/es');
    expect(safeReturnUrl('https://evil.com', '/es')).toBe('/es');
  });
});
