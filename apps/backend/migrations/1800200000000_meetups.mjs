/* eslint-disable camelcase */

/**
 * Rutamigo — initial schema, part 3: meetups ("citas"), the heart of the app.
 *
 * - meetups: one outing of ONE sport (and optionally one of its disciplines, checked by the
 *   composite foreign key to sport_disciplines). It may belong to a group and follow a route.
 *   starts_at is a timestamptz + the IANA timezone it was planned in (Bicicita stored DATE +
 *   TIME and lost a day east of UTC). Location = municipality (+ optional exact meeting point).
 *   Pace range only makes sense for pace sports (running, trail): seconds per km, min ≤ max.
 * - meetup_participants: sign-ups with attendance (signed_up → present / no_show →
 *   completed / did_not_finish) and reminder bookkeeping. Ported from Bicicita's ride_rsvps.
 * - meetup_guests: people without an account the organizer brings along (count for capacity).
 * - meetup_images, meetup_comments.
 */

export const shorthands = undefined;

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
const ATTENDANCE = "('signed_up', 'present', 'no_show', 'completed', 'did_not_finish')";

export const up = async (pgm) => {
  const userRef = { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' };

  pgm.createTable('meetups', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)' },
    discipline: { type: 'varchar(30)', comment: 'A discipline of `sport` (composite FK)' },
    group_id: { type: 'uuid', references: 'groups(id)', onDelete: 'SET NULL' },
    route_id: { type: 'uuid', references: 'routes(id)', onDelete: 'SET NULL' },
    created_by: userRef,
    title: { type: 'varchar(160)', notNull: true },
    slug: { type: 'varchar(180)', notNull: true, unique: true },
    description: { type: 'text' },

    starts_at: { type: 'timestamptz', notNull: true },
    timezone: { type: 'varchar(50)', notNull: true, default: 'Europe/Madrid' },

    municipality_id: { type: 'char(5)', notNull: true, references: 'municipalities(id)' },
    meeting_point_name: { type: 'varchar(200)' },
    meeting_latitude: { type: 'numeric(9,6)', comment: 'NULL = municipality centre' },
    meeting_longitude: { type: 'numeric(9,6)' },

    distance_km: { type: 'numeric(7,2)', check: 'distance_km IS NULL OR distance_km > 0' },
    elevation_gain_m: { type: 'integer', check: 'elevation_gain_m IS NULL OR elevation_gain_m >= 0' },
    estimated_minutes: {
      type: 'integer',
      check: 'estimated_minutes IS NULL OR estimated_minutes > 0',
    },
    level: {
      type: 'varchar(20)',
      check: "level IS NULL OR level IN ('beginner', 'intermediate', 'advanced')",
    },
    pace_min_sec_per_km: {
      type: 'integer',
      check: 'pace_min_sec_per_km IS NULL OR pace_min_sec_per_km BETWEEN 120 AND 1200',
      comment: 'Fastest pace of the group (smaller number)',
    },
    pace_max_sec_per_km: {
      type: 'integer',
      check: 'pace_max_sec_per_km IS NULL OR pace_max_sec_per_km BETWEEN 120 AND 1200',
      comment: 'Slowest pace of the group',
    },
    max_participants: {
      type: 'integer',
      check: 'max_participants IS NULL OR max_participants > 0',
      comment: 'Seat cap (participants + guests); NULL = no cap',
    },
    visibility: {
      type: 'varchar(10)',
      notNull: true,
      default: 'public',
      check: "visibility IN ('public', 'private')",
    },

    status: {
      type: 'varchar(15)',
      notNull: true,
      default: 'scheduled',
      check: "status IN ('scheduled', 'in_progress', 'finished', 'cancelled')",
    },
    started_at: { type: 'timestamptz' },
    finished_at: { type: 'timestamptz' },
    auto_closed_at: { type: 'timestamptz', comment: 'Finished by the scheduler, not by a person' },
    cancelled_at: { type: 'timestamptz' },
    cancellation_reason: { type: 'varchar(500)' },
    cancelled_by: userRef,

    instagram_url: { type: 'varchar(500)' },
    facebook_url: { type: 'varchar(500)' },
    strava_url: { type: 'varchar(500)' },
    main_image_path_base: { type: 'text' },
    meta_description: { type: 'varchar(300)' },
    ...timestamps(pgm),
  });

  pgm.addConstraint('meetups', 'meetups_discipline_of_sport', {
    foreignKeys: {
      columns: ['sport', 'discipline'],
      references: 'sport_disciplines(sport, slug)',
    },
  });
  pgm.addConstraint('meetups', 'meetups_title_not_empty', { check: 'length(trim(title)) > 0' });
  pgm.addConstraint('meetups', 'meetups_pace_range', {
    check:
      'pace_min_sec_per_km IS NULL OR pace_max_sec_per_km IS NULL OR pace_min_sec_per_km <= pace_max_sec_per_km',
  });
  pgm.addConstraint('meetups', 'meetups_meeting_point_both_or_none', {
    check: '(meeting_latitude IS NULL) = (meeting_longitude IS NULL)',
  });
  pgm.addConstraint('meetups', 'meetups_cancelled_consistent', {
    check: "(status = 'cancelled') = (cancelled_at IS NOT NULL)",
  });

  pgm.createIndex('meetups', ['sport', 'starts_at']);
  pgm.createIndex('meetups', ['municipality_id', 'starts_at']);
  pgm.createIndex('meetups', ['group_id', 'starts_at']);
  pgm.createIndex('meetups', 'route_id');
  pgm.createIndex('meetups', 'created_by');
  pgm.createIndex('meetups', 'starts_at', {
    name: 'meetups_upcoming_idx',
    where: "status IN ('scheduled', 'in_progress')",
  });
  touch(pgm, 'meetups');

  pgm.createTable('meetup_participants', {
    meetup_id: { type: 'uuid', notNull: true, references: 'meetups(id)', onDelete: 'CASCADE' },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'profiles(user_id)',
      onDelete: 'CASCADE',
    },
    attendance_status: {
      type: 'varchar(20)',
      notNull: true,
      default: 'signed_up',
      check: `attendance_status IN ${ATTENDANCE}`,
    },
    attendance_updated_at: { type: 'timestamptz' },
    reminder_push_sent_at: { type: 'timestamptz' },
    reminder_email_sent_at: { type: 'timestamptz' },
    joined_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('meetup_participants', 'meetup_participants_pkey', {
    primaryKey: ['meetup_id', 'user_id'],
  });
  pgm.createIndex('meetup_participants', 'user_id');

  pgm.createTable('meetup_guests', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    meetup_id: { type: 'uuid', notNull: true, references: 'meetups(id)', onDelete: 'CASCADE' },
    name: { type: 'varchar(80)', notNull: true },
    attendance_status: {
      type: 'varchar(20)',
      notNull: true,
      default: 'signed_up',
      check: `attendance_status IN ${ATTENDANCE}`,
    },
    added_by: userRef,
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.createIndex('meetup_guests', 'meetup_id');

  pgm.createTable('meetup_images', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    meetup_id: { type: 'uuid', notNull: true, references: 'meetups(id)', onDelete: 'CASCADE' },
    image_path_base: { type: 'text', notNull: true },
    uploaded_by: userRef,
    display_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.createIndex('meetup_images', ['meetup_id', 'display_order']);

  pgm.createTable('meetup_comments', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    meetup_id: { type: 'uuid', notNull: true, references: 'meetups(id)', onDelete: 'CASCADE' },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'profiles(user_id)',
      onDelete: 'CASCADE',
    },
    content: { type: 'text', notNull: true },
    reply_to_id: { type: 'uuid', references: 'meetup_comments(id)', onDelete: 'SET NULL' },
    is_edited: { type: 'boolean', notNull: true, default: false },
    ...timestamps(pgm),
  });
  pgm.addConstraint('meetup_comments', 'meetup_comments_not_empty', {
    check: 'length(trim(content)) > 0',
  });
  pgm.createIndex('meetup_comments', ['meetup_id', 'created_at']);
  touch(pgm, 'meetup_comments');
};

export const down = async (pgm) => {
  pgm.dropTable('meetup_comments');
  pgm.dropTable('meetup_images');
  pgm.dropTable('meetup_guests');
  pgm.dropTable('meetup_participants');
  pgm.dropTable('meetups');
};
