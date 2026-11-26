/* eslint-disable camelcase */

/**
 * Rutamigo — initial schema, part 2: groups and routes (multi-sport).
 *
 * - groups: clubs, local groups or general (online) groups. A group can practise several
 *   sports (group_sports), each with its own levels and disciplines. Location = municipality.
 * - group_members: role (owner | admin | member) and status (pending while a group with
 *   join_policy = 'approval' has not accepted the request).
 * - routes: reusable routes (GPX, distance, elevation, terrain). A route can suit several
 *   sports (route_sports), each with its own estimated time.
 * - group_routes: the routes a group usually does.
 */

export const shorthands = undefined;

const LEVELS = "ARRAY['beginner', 'intermediate', 'advanced']::text[]";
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
  const createdBy = { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' };

  // ── Groups ─────────────────────────────────────────────────────────────────────
  pgm.createTable('groups', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'varchar(120)', notNull: true },
    slug: { type: 'varchar(140)', notNull: true, unique: true },
    description: { type: 'text' },
    type: {
      type: 'varchar(10)',
      notNull: true,
      default: 'general',
      check: "type IN ('club', 'local', 'general')",
    },
    municipality_id: { type: 'char(5)', references: 'municipalities(id)' },
    main_image_path_base: { type: 'text' },
    visibility: {
      type: 'varchar(10)',
      notNull: true,
      default: 'public',
      check: "visibility IN ('public', 'private')",
    },
    join_policy: {
      type: 'varchar(10)',
      notNull: true,
      default: 'open',
      check: "join_policy IN ('open', 'approval')",
    },
    max_meetup_participants: {
      type: 'integer',
      notNull: true,
      default: 49,
      check: 'max_meetup_participants BETWEEN 1 AND 1000',
      comment: 'Default seat cap of the meetups created in this group',
    },
    attendance_enabled: { type: 'boolean', notNull: true, default: true },
    sexes: {
      type: 'text[]',
      comment: 'NULL = open to everyone; otherwise the accepted sexes',
    },
    website_url: { type: 'varchar(500)' },
    instagram_url: { type: 'varchar(500)' },
    created_by: createdBy,
    meta_description: { type: 'varchar(300)' },
    ...timestamps(pgm),
  });
  pgm.addConstraint('groups', 'groups_local_has_municipality', {
    check: "type <> 'local' OR municipality_id IS NOT NULL",
  });
  pgm.addConstraint('groups', 'groups_sexes_valid', {
    check:
      "sexes IS NULL OR (sexes <> '{}' AND sexes <@ ARRAY['male', 'female', 'other']::text[])",
  });
  pgm.createIndex('groups', 'municipality_id');
  pgm.createIndex('groups', 'type');
  pgm.createIndex('groups', 'created_at');
  touch(pgm, 'groups');

  pgm.createTable('group_sports', {
    group_id: { type: 'uuid', notNull: true, references: 'groups(id)', onDelete: 'CASCADE' },
    sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)' },
    levels: {
      type: 'text[]',
      notNull: true,
      default: '{}',
      comment: 'Levels the group caters for; empty = all levels',
    },
    discipline_slugs: { type: 'text[]', notNull: true, default: '{}' },
    is_primary: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('group_sports', 'group_sports_pkey', { primaryKey: ['group_id', 'sport'] });
  pgm.addConstraint('group_sports', 'group_sports_levels_valid', {
    check: `levels <@ ${LEVELS}`,
  });
  pgm.createIndex('group_sports', 'sport');
  pgm.createIndex('group_sports', 'group_id', {
    name: 'group_sports_one_primary_idx',
    unique: true,
    where: 'is_primary',
  });

  pgm.createTable('group_members', {
    group_id: { type: 'uuid', notNull: true, references: 'groups(id)', onDelete: 'CASCADE' },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'profiles(user_id)',
      onDelete: 'CASCADE',
    },
    role: {
      type: 'varchar(10)',
      notNull: true,
      default: 'member',
      check: "role IN ('owner', 'admin', 'member')",
    },
    status: {
      type: 'varchar(10)',
      notNull: true,
      default: 'active',
      check: "status IN ('active', 'pending')",
    },
    joined_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('group_members', 'group_members_pkey', { primaryKey: ['group_id', 'user_id'] });
  pgm.createIndex('group_members', 'user_id');
  pgm.createIndex('group_members', ['group_id', 'status']);

  pgm.createTable('group_images', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    group_id: { type: 'uuid', notNull: true, references: 'groups(id)', onDelete: 'CASCADE' },
    image_path_base: { type: 'text', notNull: true },
    uploaded_by: createdBy,
    display_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.createIndex('group_images', ['group_id', 'display_order']);

  // ── Routes ─────────────────────────────────────────────────────────────────────
  pgm.createTable('routes', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    title: { type: 'varchar(160)', notNull: true },
    slug: { type: 'varchar(180)', notNull: true, unique: true },
    description: { type: 'text' },
    municipality_id: {
      type: 'char(5)',
      notNull: true,
      references: 'municipalities(id)',
      comment: 'Where the route starts',
    },
    start_latitude: { type: 'numeric(9,6)', comment: 'Exact start; NULL = municipality centre' },
    start_longitude: { type: 'numeric(9,6)' },
    distance_km: { type: 'numeric(7,2)', check: 'distance_km IS NULL OR distance_km > 0' },
    elevation_gain_m: { type: 'integer', check: 'elevation_gain_m IS NULL OR elevation_gain_m >= 0' },
    elevation_loss_m: { type: 'integer', check: 'elevation_loss_m IS NULL OR elevation_loss_m >= 0' },
    max_altitude_m: { type: 'integer' },
    route_type: {
      type: 'varchar(20)',
      check: "route_type IS NULL OR route_type IN ('circular', 'point_to_point', 'out_and_back')",
    },
    terrain: {
      type: 'text[]',
      notNull: true,
      default: '{}',
      comment: 'asphalt | dirt_track | trail | technical | rock | snow | sand | mixed',
    },
    difficulty: {
      type: 'varchar(20)',
      check: "difficulty IS NULL OR difficulty IN ('beginner', 'intermediate', 'advanced')",
    },
    gpx_file_path: { type: 'varchar(500)' },
    url: { type: 'varchar(500)', comment: 'External link (Wikiloc, Strava…)' },
    main_image_path_base: { type: 'text' },
    is_published: { type: 'boolean', notNull: true, default: true },
    created_by: createdBy,
    meta_description: { type: 'varchar(300)' },
    ...timestamps(pgm),
  });
  pgm.addConstraint('routes', 'routes_title_not_empty', { check: 'length(trim(title)) > 0' });
  pgm.addConstraint('routes', 'routes_start_both_or_none', {
    check: '(start_latitude IS NULL) = (start_longitude IS NULL)',
  });
  pgm.addConstraint('routes', 'routes_terrain_valid', {
    check:
      "terrain <@ ARRAY['asphalt', 'dirt_track', 'trail', 'technical', 'rock', 'snow', 'sand', 'mixed']::text[]",
  });
  pgm.createIndex('routes', 'municipality_id');
  pgm.createIndex('routes', ['start_latitude', 'start_longitude']);
  pgm.createIndex('routes', 'created_by');
  touch(pgm, 'routes');

  pgm.createTable('route_sports', {
    route_id: { type: 'uuid', notNull: true, references: 'routes(id)', onDelete: 'CASCADE' },
    sport: { type: 'varchar(30)', notNull: true, references: 'sports(slug)' },
    estimated_minutes: {
      type: 'integer',
      check: 'estimated_minutes IS NULL OR estimated_minutes > 0',
    },
  });
  pgm.addConstraint('route_sports', 'route_sports_pkey', { primaryKey: ['route_id', 'sport'] });
  pgm.createIndex('route_sports', 'sport');

  pgm.createTable('route_images', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    route_id: { type: 'uuid', notNull: true, references: 'routes(id)', onDelete: 'CASCADE' },
    image_path_base: { type: 'text', notNull: true },
    uploaded_by: createdBy,
    display_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.createIndex('route_images', ['route_id', 'display_order']);

  pgm.createTable('group_routes', {
    group_id: { type: 'uuid', notNull: true, references: 'groups(id)', onDelete: 'CASCADE' },
    route_id: { type: 'uuid', notNull: true, references: 'routes(id)', onDelete: 'CASCADE' },
    display_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('CURRENT_TIMESTAMP') },
  });
  pgm.addConstraint('group_routes', 'group_routes_pkey', { primaryKey: ['group_id', 'route_id'] });
  pgm.createIndex('group_routes', 'route_id');
};

export const down = async (pgm) => {
  pgm.dropTable('group_routes');
  pgm.dropTable('route_images');
  pgm.dropTable('route_sports');
  pgm.dropTable('routes');
  pgm.dropTable('group_images');
  pgm.dropTable('group_members');
  pgm.dropTable('group_sports');
  pgm.dropTable('groups');
};
