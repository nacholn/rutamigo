import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isMunicipalitySlug, provinceSlug, slugifyMunicipality } from '@rutamigo/config';
import { municipalitySlugs, provinceSuffix, slugifyName } from '../../../../migrations/1802000000000_municipality-slug.mjs';

/** id,name,search_name,province_code,province_name,lat,lng — no quoted commas in the names we read. */
function csvRows() {
  const text = readFileSync(join(__dirname, '../../../../data/municipalities.csv'), 'utf8');
  return text
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const cells: string[] = [];
      let cell = '';
      let quoted = false;
      for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (ch === ',' && !quoted) {
          cells.push(cell);
          cell = '';
        } else cell += ch;
      }
      cells.push(cell);
      return { id: cells[0], name: cells[1], province_name: cells[4] };
    });
}

describe('municipality slugs', () => {
  it('folds accents, ñ and punctuation', () => {
    expect(slugifyMunicipality('San Sebastián de los Reyes')).toBe('san-sebastian-de-los-reyes');
    expect(slugifyMunicipality('A Baña')).toBe('a-bana');
    expect(slugifyMunicipality("L'Hospitalet de Llobregat")).toBe('l-hospitalet-de-llobregat');
    expect(provinceSlug('Araba/Álava')).toBe('alava');
    expect(provinceSlug('A Coruña')).toBe('a-coruna');
  });

  it('the migration copy matches @rutamigo/config for every town', () => {
    const mismatches = csvRows().filter(
      (row) =>
        slugifyName(row.name) !== slugifyMunicipality(row.name) ||
        provinceSuffix(row.province_name) !== provinceSlug(row.province_name)
    );
    expect(mismatches).toEqual([]);
  });

  it('gives every town a unique, valid slug; repeated names carry the province', () => {
    const slugs = municipalitySlugs(csvRows());
    const values = slugs.map((s: { slug: string }) => s.slug);
    expect(new Set(values).size).toBe(values.length);
    expect(values.every((v: string) => isMunicipalitySlug(v))).toBe(true);
    expect(values).toContain('san-sebastian-de-los-reyes');
    expect(values).toContain('vigo');
    expect(values).toContain('cieza-murcia');
    expect(values).not.toContain('cieza');
  });
});
