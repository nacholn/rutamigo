/* eslint-disable camelcase */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Rutamigo — initial schema, part 1: platform base, locations, sports catalogue and people.
 *
 * - municipalities: the INE list of Spanish municipalities (code, official name, province,
 *   centre coordinates), seeded from data/municipalities.csv (built by
 *   scripts/build-municipalities.mjs from INE + Wikidata; same table as ComuniJob).
 *   Read-only reference data: a new INE year is applied with a NEW migration, never by
 *   editing this one. Every located entity (profiles, groups, routes, meetups) references it
 *   instead of storing a free-text city, so filtering by town/province is an indexed join and
 *   "near me" is a bounding box on its coordinates.
 * - sports / sport_disciplines: the multi-sport catalogue (running, trail, trekking and their
 *   disciplines), seeded from data/sports.json. Slugs are the primary keys, so filters need no
 *   join and a meetup's (sport, discipline) pair is checked by a composite foreign key.
 * - profiles: one row per Supabase Auth user (auth.users lives in Supabase, not here).
 * - profile_sports: the sports each person practises, with level, disciplines and pace.
 * - friend_requests, friendships, blocked_users: social graph (from Bicicita).
 * - notifications, push_subscriptions (web push and native tokens).
 */

export const shorthands = undefined;

const DATA = (file) => fileURLToPath(new URL(`../data/${file}`, import.meta.url));
const BATCH = 1000;

/** Minimal CSV reader for our own file: comma-separated, fields optionally "quoted". */
function parseCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const cells = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') {
          quoted = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ',') {
        cells.push(cell);
        cell = '';
      } else {
        cell += ch;
      }
    }
    cells.push(cell);
    rows.push(cells);
  }
  return rows.slice(1); // header
}

/** Literal for trusted, repo-controlled seed data (no user input reaches this). */
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;

const LEVELS = "('beginner', 'intermediate', 'advanced')";
const timestamps = (pgm) => ({
  created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
});
const touch = (pgm, table) =>
  pgm.sql(`
    CREATE TRIGGER ${table}_updated_at
    BEFORE UPDATE ON ${table}
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  `);

export const up = async (pgm) => {
  pgm.sql('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
  pgm.sql('CREATE EXTENSION IF NOT EXISTS unaccent;');
  pgm.sql(`
    CREATE OR REPLACE FUNCTION update_updated_at_column()
    RETURNS TRIGGER AS $$
    BEGIN
      NEW.updated_at = CURRENT_TIMESTAMP;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);

  // ── Municipalities (INE) ───────────────────────────────────────────────────────
  pgm.createTable('municipalities', {
    id: { type: 'char(5)', primaryKey: true, comment: 'INE code: province (2) + municipality (3)' },
    name: { type: 'varchar(120)', notNull: true },
    search_name: {
      type: 'varchar(120)',
      notNull: true,
      comment: 'normalizeSearch(name): lowercase, no accents',
    },
    province_code: { type: 'char(2)', notNull: true },
    province_name: { type: 'varchar(60)', notNull: true },
    latitude: { type: 'numeric(9,6)', notNull: true },
    longitude: { type: 'numeric(9,6)', notNull: true },
  });
  pgm.sql(
    'CREATE INDEX municipalities_search_name_idx ON municipalities (search_name text_pattern_ops)'
  );
  pgm.createIndex('municipalities', 'province_code');
  pgm.createIndex('municipalities', ['latitude', 'longitude']);

  const rows = parseCsv(readFileSync(DATA('municipalities.csv'), 'utf8'));
  for (let i = 0; i < rows.length; i += BATCH) {
    const values = rows
      .slice(i, i + BATCH)
      .map(
        ([id, name, searchName, provinceCode, provinceName, lat, lng]) =>
          `(${lit(id)}, ${lit(name)}, ${lit(searchName)}, ${lit(provinceCode)}, ${lit(provinceName)}, ${Number(lat)}, ${Number(lng)})`
      )
      .join(',\n');
    pgm.sql(
      `INSERT INTO municipalities (id, name, search_name, province_code, province_name, latitude, longitude) VALUES\n${values}`
    );
  }

  // ── Sports catalogue ───────────────────────────────────────────────────────────
  pgm.createTable('sports', {
    slug: { type: 'varchar(30)', primaryKey: true },
    name: { type: 'jsonb', notNull: true, comment: 'Translated name: {"es": …, "en": …, "fr": …}' },
    color: { type: 'varchar(7)', notNull: true, comment: 'Brand colour (hex)' },
    icon: { type: 'varchar(40)', notNull: true, comment: 'lucide-react icon name' },
    primary_metric: {
      type: 'varchar(10)',
      notNull: true,
      check: "primary_metric IN ('pace', 'duration')",
    },
    display_order: { type: 'smallint', notNull: true, default: 0 },
    is_active: { type: 'boolean', notNull: true, default: true },
    ...timestamps(pgm),
  });
  pgm.sql(`ALTER TABLE sports ADD CONSTRAINT sports_name_has_es CHECK (name ? 'es')`);
  touch(pgm, 'sports');

  pgm.createTable('sport_disciplines', {
    sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)', onDelete: 'CASCADE' },
    slug: { type: 'varchar(30)', notNull: true },
    name: { type: 'jsonb', notNull: true },
    display_order: { type: 'smallint', notNull: true, default: 0 },
    is_active: { type: 'boolean', notNull: true, default: true },
  });
  pgm.addConstraint('sport_disciplines', 'sport_disciplines_pkey', {
    primaryKey: ['sport', 'slug'],
  });
  pgm.sql(`ALTER TABLE sport_disciplines ADD CONSTRAINT sport_disciplines_name_has_es CHECK (name ? 'es')`);

  const sports = JSON.parse(readFileSync(DATA('sports.json'), 'utf8'));
  sports.forEach((sport, i) => {
    pgm.sql(
      `INSERT INTO sports (slug, name, color, icon, primary_metric, display_order) VALUES (${lit(sport.slug)}, ${lit(JSON.stringify(sport.name))}::jsonb, ${lit(sport.color)}, ${lit(sport.icon)}, ${lit(sport.primary_metric)}, ${i})`
    );
    sport.disciplines.forEach((d, j) => {
      pgm.sql(
        `INSERT INTO sport_disciplines (sport, slug, name, display_order) VALUES (${lit(sport.slug)}, ${lit(d.slug)}, ${lit(JSON.stringify(d.name))}::jsonb, ${j})`
      );
    });
  });

  // ── Profiles ───────────────────────────────────────────────────────────────────
  pgm.createTable('profiles', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: {
      type: 'uuid',
      notNull: true,
      unique: true,
      comment: 'auth.users.id in Supabase Auth',
    },
    email: { type: 'varchar(255)', notNull: true },
    name: { type: 'varchar(120)', notNull: true },
    bio: { type: 'text' },
    avatar_path_base: {
      type: 'text',
      comment: 'Uploaded avatar without size suffix: /uploads/images/{base}_{size}.webp',
    },
    date_of_birth: { type: 'date' },
    sex: { type: 'varchar(10)', check: "sex IS NULL OR sex IN ('male', 'female', 'other')" },
    locale: {
      type: 'varchar(5)',
      notNull: true,
      default: 'es',
      check: "locale IN ('es', 'en', 'fr')",
    },
    municipality_id: {
      type: 'char(5)',
      references: 'municipalities(id)',
      comment: 'Home town. NULL only while the sign-up is not finished',
    },
    is_admin: { type: 'boolean', notNull: true, default: false },
    is_active: {
      type: 'boolean',
      notNull: true,
      default: true,
      comment: 'false = blocked from the admin panel (withAuth answers 403)',
    },
    notification_preferences: { type: 'jsonb', notNull: true, default: '{}' },
    accepted_terms_at: { type: 'timestamptz' },
    last_login_at: { type: 'timestamptz' },
    last_seen_at: { type: 'timestamptz' },
    ...timestamps(pgm),
  });
  pgm.createIndex('profiles', 'lower(email)', { name: 'profiles_email_lower_idx' });
  pgm.createIndex('profiles', 'municipality_id');
  pgm.createIndex('profiles', 'created_at');
  touch(pgm, 'profiles');

  pgm.createTable('profile_sports', {
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'profiles(user_id)',
      onDelete: 'CASCADE',
    },
    sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)' },
    level: { type: 'varchar(20)', notNull: true, check: `level IN ${LEVELS}` },
    discipline_slugs: {
      type: 'text[]',
      notNull: true,
      default: '{}',
      comment: 'Disciplines of this sport (validated by @rutamigo/config parseDisciplines)',
    },
    pace_sec_per_km: {
      type: 'integer',
      check: 'pace_sec_per_km IS NULL OR pace_sec_per_km BETWEEN 120 AND 1200',
      comment: 'Usual pace in seconds per km (running and trail)',
    },
    is_primary: { type: 'boolean', notNull: true, default: false },
    ...timestamps(pgm),
  });
  pgm.addConstraint('profile_sports', 'profile_sports_pkey', { primaryKey: ['user_id', 'sport'] });
  pgm.createIndex('profile_sports', ['sport', 'level']);
  pgm.createIndex('profile_sports', 'user_id', {
    name: 'profile_sports_one_primary_idx',
    unique: true,
    where: 'is_primary',
  });
  touch(pgm, 'profile_sports');

  // ── Social graph ───────────────────────────────────────────────────────────────
  const userRef = { type: 'uuid', notNull: true, references: 'profiles(user_id)', onDelete: 'CASCADE' };

  pgm.createTable('friend_requests', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    requester_id: userRef,
    addressee_id: userRef,
    status: {
      type: 'varchar(20)',
      notNull: true,
      default: 'pending',
      check: "status IN ('pending', 'accepted', 'rejected')",
    },
    ...timestamps(pgm),
  });
  pgm.addConstraint('friend_requests', 'friend_requests_not_self', {
    check: 'requester_id <> addressee_id',
  });
  // Only one open request per pair and direction; history of answered ones is kept.
  pgm.createIndex('friend_requests', ['requester_id', 'addressee_id'], {
    name: 'friend_requests_one_pending_idx',
    unique: true,
    where: "status = 'pending'",
  });
  pgm.createIndex('friend_requests', ['addressee_id', 'status']);
  touch(pgm, 'friend_requests');

  pgm.createTable('friendships', {
    user_id: userRef,
    friend_id: userRef,
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('friendships', 'friendships_pkey', { primaryKey: ['user_id', 'friend_id'] });
  pgm.addConstraint('friendships', 'friendships_not_self', { check: 'user_id <> friend_id' });
  pgm.createIndex('friendships', 'friend_id');

  pgm.createTable('blocked_users', {
    blocker_id: userRef,
    blocked_id: userRef,
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('blocked_users', 'blocked_users_pkey', {
    primaryKey: ['blocker_id', 'blocked_id'],
  });
  pgm.addConstraint('blocked_users', 'blocked_users_not_self', { check: 'blocker_id <> blocked_id' });
  pgm.createIndex('blocked_users', 'blocked_id');

  // ── Notifications and push ─────────────────────────────────────────────────────
  pgm.createTable('notifications', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: userRef,
    type: {
      type: 'varchar(50)',
      notNull: true,
      comment: 'NOTIFICATION_TYPES in the backend (no CHECK: new types need no migration)',
    },
    title: { type: 'varchar(255)', notNull: true },
    message: { type: 'text', notNull: true },
    actor_id: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'CASCADE' },
    related_type: { type: 'varchar(50)' },
    related_id: { type: 'uuid' },
    action_url: { type: 'varchar(500)' },
    is_read: { type: 'boolean', notNull: true, default: false },
    read_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.createIndex('notifications', ['user_id', 'is_read', { name: 'created_at', sort: 'DESC' }]);

  pgm.createTable('push_subscriptions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: userRef,
    platform: {
      type: 'varchar(10)',
      notNull: true,
      default: 'web',
      check: "platform IN ('web', 'android', 'ios')",
    },
    endpoint: {
      type: 'text',
      notNull: true,
      unique: true,
      comment: 'Web Push endpoint, or the FCM/APNs token on native',
    },
    p256dh: { type: 'text' },
    auth: { type: 'text' },
    user_agent: { type: 'text' },
    last_used_at: { type: 'timestamptz' },
    last_send_success: { type: 'boolean' },
    ...timestamps(pgm),
  });
  pgm.addConstraint('push_subscriptions', 'push_subscriptions_web_keys', {
    check: "platform <> 'web' OR (p256dh IS NOT NULL AND auth IS NOT NULL)",
  });
  pgm.createIndex('push_subscriptions', 'user_id');
  touch(pgm, 'push_subscriptions');
};

export const down = async (pgm) => {
  pgm.dropTable('push_subscriptions');
  pgm.dropTable('notifications');
  pgm.dropTable('blocked_users');
  pgm.dropTable('friendships');
  pgm.dropTable('friend_requests');
  pgm.dropTable('profile_sports');
  pgm.dropTable('profiles');
  pgm.dropTable('sport_disciplines');
  pgm.dropTable('sports');
  pgm.dropTable('municipalities');
  pgm.sql('DROP FUNCTION IF EXISTS update_updated_at_column();');
};
