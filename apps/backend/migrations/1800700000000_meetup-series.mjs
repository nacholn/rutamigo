/* eslint-disable camelcase */

/**
 * Rutamigo — recurring meetups ("citas fijas", Block 5).
 *
 * - meetup_series: a meetup template (the same columns a meetup copies: sport + discipline
 *   with the composite FK, title, town, meeting point, distance, elevation, duration, level,
 *   pace, attributes, capacity, visibility, route, social URLs) plus a weekly rule: every
 *   interval_weeks (1..4) weeks on weekdays (ISO 1..7) at local_time in timezone, from
 *   starts_on to ends_on (inclusive, NULL = open). Series only exist inside a group. The backend
 *   materialises occurrences horizon_days (7..60) ahead. Paused series (is_active = false,
 *   paused_at set) generate nothing.
 * - meetups.series_id + series_occurrence_date: an occurrence of a series (both or neither).
 *   UNIQUE (series_id, series_occurrence_date) makes generation idempotent (ON CONFLICT DO
 *   NOTHING); NULLs never collide, so one-off meetups are unaffected. Deleting a series (no
 *   endpoint does it) only unlinks its meetups (BEFORE DELETE trigger). series_detached = edited on its own ("only
 *   this one"): series edits no longer touch it.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  const userRef = { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' };

  pgm.createTable('meetup_series', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    group_id: { type: 'uuid', notNull: true, references: 'groups(id)', onDelete: 'CASCADE' },
    created_by: { ...userRef, comment: 'Organiser of every occurrence' },

    // Template (mirrors meetups)
    sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)' },
    discipline: { type: 'varchar(30)' },
    route_id: { type: 'uuid', references: 'routes(id)', onDelete: 'SET NULL' },
    title: { type: 'varchar(160)', notNull: true },
    description: { type: 'text' },
    municipality_id: { type: 'char(5)', notNull: true, references: 'municipalities(id)' },
    meeting_point_name: { type: 'varchar(200)' },
    meeting_latitude: { type: 'numeric(9,6)' },
    meeting_longitude: { type: 'numeric(9,6)' },
    distance_km: { type: 'numeric(7,2)', check: 'distance_km IS NULL OR distance_km > 0' },
    elevation_gain_m: { type: 'integer', check: 'elevation_gain_m IS NULL OR elevation_gain_m >= 0' },
    estimated_minutes: { type: 'integer', check: 'estimated_minutes IS NULL OR estimated_minutes > 0' },
    level: {
      type: 'varchar(20)',
      check: "level IS NULL OR level IN ('beginner', 'intermediate', 'advanced')",
    },
    pace_min_sec_per_km: {
      type: 'integer',
      check: 'pace_min_sec_per_km IS NULL OR pace_min_sec_per_km BETWEEN 60 AND 1200',
    },
    pace_max_sec_per_km: {
      type: 'integer',
      check: 'pace_max_sec_per_km IS NULL OR pace_max_sec_per_km BETWEEN 60 AND 1200',
    },
    attributes: { type: 'jsonb', notNull: true, default: '{}' },
    max_participants: { type: 'integer', check: 'max_participants IS NULL OR max_participants > 0' },
    visibility: {
      type: 'varchar(10)',
      notNull: true,
      default: 'public',
      check: "visibility IN ('public', 'private')",
    },
    instagram_url: { type: 'varchar(500)' },
    facebook_url: { type: 'varchar(500)' },
    strava_url: { type: 'varchar(500)' },

    // Rule
    frequency: { type: 'varchar(10)', notNull: true, default: 'weekly', check: "frequency IN ('weekly')" },
    interval_weeks: { type: 'integer', notNull: true, default: 1, check: 'interval_weeks BETWEEN 1 AND 4' },
    weekdays: { type: 'smallint[]', notNull: true, comment: 'ISO weekdays 1 = Monday … 7 = Sunday' },
    local_time: { type: 'time', notNull: true, comment: 'Wall-clock time in `timezone`' },
    timezone: { type: 'varchar(50)', notNull: true, default: 'Europe/Madrid' },
    starts_on: { type: 'date', notNull: true },
    ends_on: { type: 'date', comment: 'Inclusive; NULL = open-ended' },
    horizon_days: { type: 'integer', notNull: true, default: 14, check: 'horizon_days BETWEEN 7 AND 60' },

    is_active: { type: 'boolean', notNull: true, default: true },
    paused_at: { type: 'timestamptz' },
    last_generated_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });

  pgm.addConstraint('meetup_series', 'meetup_series_discipline_of_sport', {
    foreignKeys: { columns: ['sport', 'discipline'], references: 'sport_disciplines(sport, slug)' },
  });
  pgm.addConstraint('meetup_series', 'meetup_series_title_not_empty', { check: 'length(trim(title)) > 0' });
  pgm.addConstraint('meetup_series', 'meetup_series_pace_range', {
    check:
      'pace_min_sec_per_km IS NULL OR pace_max_sec_per_km IS NULL OR pace_min_sec_per_km <= pace_max_sec_per_km',
  });
  pgm.addConstraint('meetup_series', 'meetup_series_meeting_point_both_or_none', {
    check: '(meeting_latitude IS NULL) = (meeting_longitude IS NULL)',
  });
  pgm.addConstraint('meetup_series', 'meetup_series_attributes_is_object', {
    check: "jsonb_typeof(attributes) = 'object'",
  });
  pgm.addConstraint('meetup_series', 'meetup_series_weekdays_valid', {
    check: "cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]",
  });
  pgm.addConstraint('meetup_series', 'meetup_series_ends_after_start', {
    check: 'ends_on IS NULL OR ends_on >= starts_on',
  });
  pgm.addConstraint('meetup_series', 'meetup_series_paused_consistent', {
    check: 'is_active = (paused_at IS NULL)',
  });

  pgm.createIndex('meetup_series', ['group_id', 'created_at', 'id'], { name: 'meetup_series_group_keyset_idx' });
  pgm.createIndex('meetup_series', 'id', { name: 'meetup_series_active_idx', where: 'is_active' });
  pgm.createIndex('meetup_series', 'created_by');
  // updated_at = last real edit: the generator's bookkeeping (last_generated_at) does not bump it.
  pgm.sql(`
    CREATE TRIGGER meetup_series_updated_at
    BEFORE UPDATE ON meetup_series
    FOR EACH ROW
    WHEN (OLD.last_generated_at IS NOT DISTINCT FROM NEW.last_generated_at)
    EXECUTE FUNCTION update_updated_at_column();
  `);

  pgm.addColumns('meetups', {
    series_id: { type: 'uuid', comment: 'Occurrence of this meetup_series (NULL = one-off meetup)' },
    series_occurrence_date: { type: 'date', comment: 'Local date of the occurrence in the series timezone' },
    series_detached: {
      type: 'boolean',
      notNull: true,
      default: false,
      comment: 'Edited on its own: series edits no longer touch it',
    },
  });
  // Deleting a series (no endpoint does it) unlinks its meetups first, both columns at once,
  // so the both-or-neither CHECK holds (ON DELETE SET NULL (cols) only accepts FK columns).
  pgm.sql(`
    ALTER TABLE meetups ADD CONSTRAINT meetups_series_id_fkey
      FOREIGN KEY (series_id) REFERENCES meetup_series(id)
  `);
  pgm.sql(`
    CREATE FUNCTION meetup_series_unlink_meetups() RETURNS trigger AS $$
    BEGIN
      UPDATE meetups SET series_id = NULL, series_occurrence_date = NULL WHERE series_id = OLD.id;
      RETURN OLD;
    END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER meetup_series_unlink_meetups
    BEFORE DELETE ON meetup_series
    FOR EACH ROW EXECUTE FUNCTION meetup_series_unlink_meetups();
  `);
  pgm.addConstraint('meetups', 'meetups_series_both_or_none', {
    check: '(series_id IS NULL) = (series_occurrence_date IS NULL)',
  });
  pgm.addConstraint('meetups', 'meetups_series_occurrence_unique', {
    unique: ['series_id', 'series_occurrence_date'],
  });
  pgm.createIndex('meetups', ['series_id', 'starts_at'], {
    name: 'meetups_series_starts_at_idx',
    where: 'series_id IS NOT NULL',
  });
};

export const down = async (pgm) => {
  pgm.dropIndex('meetups', ['series_id', 'starts_at'], { name: 'meetups_series_starts_at_idx' });
  pgm.dropConstraint('meetups', 'meetups_series_occurrence_unique');
  pgm.dropConstraint('meetups', 'meetups_series_both_or_none');
  pgm.dropConstraint('meetups', 'meetups_series_id_fkey');
  pgm.dropColumns('meetups', ['series_id', 'series_occurrence_date', 'series_detached']);
  pgm.dropTable('meetup_series');
  pgm.sql('DROP FUNCTION meetup_series_unlink_meetups()');
};
