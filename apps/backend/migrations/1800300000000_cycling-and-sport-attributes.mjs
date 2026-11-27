/* eslint-disable camelcase */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Rutamigo — cycling and sport-specific attributes.
 *
 * - New primary metric `speed` (km/h on screen, still stored as seconds per km).
 * - Cycling seeded from data/sports-cycling.json (data/sports.json belongs to the initial
 *   migration and is not touched). Its disciplines are the bike types: road, mtb, e_mtb,
 *   gravel, enduro, urban.
 * - Pace CHECKs widened to the envelope of every sport (60–1200 s/km, i.e. up to 60 km/h). The
 *   exact range per sport is validated by @rutamigo/config (PACE_BOUNDS).
 * - `attributes jsonb` on profile_sports and meetups: answers to the questions each sport
 *   declares in @rutamigo/config SPORT_ATTRIBUTES (validated there, not by the database).
 *   GIN index on meetups.attributes for filters such as `attributes @> '{"no_drop": true}'`.
 */

export const shorthands = undefined;

const DATA = (file) => fileURLToPath(new URL(`../data/${file}`, import.meta.url));
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;

const PACE_COLUMNS = [
  ['profile_sports', 'pace_sec_per_km'],
  ['meetups', 'pace_min_sec_per_km'],
  ['meetups', 'pace_max_sec_per_km'],
];

const setPaceChecks = (pgm, min) => {
  for (const [table, column] of PACE_COLUMNS) {
    pgm.sql(`ALTER TABLE ${table} DROP CONSTRAINT ${table}_${column}_check`);
    pgm.sql(
      `ALTER TABLE ${table} ADD CONSTRAINT ${table}_${column}_check CHECK (${column} IS NULL OR ${column} BETWEEN ${min} AND 1200)`
    );
  }
};

export const up = async (pgm) => {
  pgm.sql('ALTER TABLE sports DROP CONSTRAINT sports_primary_metric_check');
  pgm.sql(
    "ALTER TABLE sports ADD CONSTRAINT sports_primary_metric_check CHECK (primary_metric IN ('pace', 'duration', 'speed'))"
  );

  const sports = JSON.parse(readFileSync(DATA('sports-cycling.json'), 'utf8'));
  for (const sport of sports) {
    pgm.sql(
      `INSERT INTO sports (slug, name, color, icon, primary_metric, display_order)
       VALUES (${lit(sport.slug)}, ${lit(JSON.stringify(sport.name))}::jsonb, ${lit(sport.color)}, ${lit(sport.icon)}, ${lit(sport.primary_metric)},
               (SELECT COALESCE(MAX(display_order) + 1, 0) FROM sports))
       ON CONFLICT (slug) DO NOTHING`
    );
    sport.disciplines.forEach((d, j) => {
      pgm.sql(
        `INSERT INTO sport_disciplines (sport, slug, name, display_order)
         VALUES (${lit(sport.slug)}, ${lit(d.slug)}, ${lit(JSON.stringify(d.name))}::jsonb, ${j})
         ON CONFLICT (sport, slug) DO NOTHING`
      );
    });
  }

  setPaceChecks(pgm, 60);

  for (const table of ['profile_sports', 'meetups']) {
    pgm.addColumn(table, {
      attributes: {
        type: 'jsonb',
        notNull: true,
        default: '{}',
        comment: 'Answers to the sport questions (@rutamigo/config SPORT_ATTRIBUTES)',
      },
    });
    pgm.addConstraint(table, `${table}_attributes_is_object`, {
      check: "jsonb_typeof(attributes) = 'object'",
    });
  }
  pgm.createIndex('meetups', 'attributes', { method: 'gin', name: 'meetups_attributes_gin_idx' });
};

export const down = async (pgm) => {
  pgm.dropIndex('meetups', 'attributes', { name: 'meetups_attributes_gin_idx' });
  for (const table of ['meetups', 'profile_sports']) {
    pgm.dropConstraint(table, `${table}_attributes_is_object`);
    pgm.dropColumn(table, 'attributes');
  }

  // Profile cycling rows go away with the sport (their paces could not pass the old check).
  // Cycling groups, routes or meetups make the DELETE fail on purpose: no silent data loss.
  pgm.sql("DELETE FROM profile_sports WHERE sport = 'cycling'");
  pgm.sql("DELETE FROM sport_disciplines WHERE sport = 'cycling'");
  pgm.sql("DELETE FROM sports WHERE slug = 'cycling'");
  setPaceChecks(pgm, 120);

  pgm.sql('ALTER TABLE sports DROP CONSTRAINT sports_primary_metric_check');
  pgm.sql(
    "ALTER TABLE sports ADD CONSTRAINT sports_primary_metric_check CHECK (primary_metric IN ('pace', 'duration'))"
  );
};
