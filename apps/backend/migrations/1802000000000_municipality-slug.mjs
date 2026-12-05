/* eslint-disable camelcase */

/**
 * Rutamigo — URL slug of every municipality (docs/features/FEATURE_CITY_DIRECTORY.md).
 *
 * The public city pages live at /es/grupos/ciudades/{slug} · /en/groups/cities/{slug}. The slug
 * is the town name folded (`slugifyMunicipality` in @rutamigo/config); the few names repeated in
 * several provinces (Cieza, Arroyomolinos, El Molar…) all take the province as a suffix
 * («cieza-murcia», «cieza-cantabria») so none of them owns the bare name.
 */

export const shorthands = undefined;

/** MUST match `normalizeSearch` + `slugifyMunicipality` of @rutamigo/config (a test checks it). */
export function slugifyName(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñç]+/g, ' ')
    .trim()
    .replace(/ñ/g, 'n')
    .replace(/ç/g, 'c')
    .replace(/ /g, '-');
}

/** MUST match `provinceSlug` of @rutamigo/config. */
export function provinceSuffix(provinceName) {
  const parts = provinceName.split('/');
  return slugifyName(parts[parts.length - 1]);
}

/** `[{ id, name, province_name }]` → `[{ id, slug }]`, unique. */
export function municipalitySlugs(rows) {
  const count = new Map();
  for (const r of rows) {
    const base = slugifyName(r.name);
    count.set(base, (count.get(base) ?? 0) + 1);
  }
  return rows.map((r) => {
    const base = slugifyName(r.name);
    return { id: r.id, slug: count.get(base) > 1 ? `${base}-${provinceSuffix(r.province_name)}` : base };
  });
}

const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const BATCH = 1000;

export const up = async (pgm) => {
  pgm.addColumns('municipalities', { slug: { type: 'varchar(120)' } });

  const { rows } = await pgm.db.query('SELECT id, name, province_name FROM municipalities ORDER BY id');
  const slugs = municipalitySlugs(rows);
  for (let i = 0; i < slugs.length; i += BATCH) {
    const values = slugs
      .slice(i, i + BATCH)
      .map((s) => `(${lit(s.id)}, ${lit(s.slug)})`)
      .join(',\n');
    pgm.sql(`UPDATE municipalities m SET slug = v.slug FROM (VALUES\n${values}\n) AS v(id, slug) WHERE m.id = v.id`);
  }

  pgm.alterColumn('municipalities', 'slug', { notNull: true });
  pgm.addConstraint('municipalities', 'municipalities_slug_key', { unique: 'slug' });
};

export const down = async (pgm) => {
  pgm.dropConstraint('municipalities', 'municipalities_slug_key');
  pgm.dropColumns('municipalities', ['slug']);
};
