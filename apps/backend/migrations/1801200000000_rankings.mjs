/* eslint-disable camelcase */

/**
 * Rutamigo — monthly rankings (Block 11). See docs/features/FEATURE_RANKINGS.md.
 *
 * - profiles.exclude_from_ranking: set from webadmin; the user keeps their rows (score,
 *   breakdown) but never gets a position.
 * - user_activity_days: one row per user and local day (Europe/Madrid) with app activity.
 *   last_seen_at is overwritten on every visit, so this is the only record of "days active in a
 *   month". Written by withAuth in the same statement as the throttled last_seen_at update.
 * - ranking_config: scoring weights / caps / eligibility editable from webadmin, one jsonb object
 *   per key (general, organizers, eligibility). Seeded with a frozen copy of
 *   RANKING_DEFAULT_CONFIG (packages/config/src/rankings.ts): a migration cannot import the
 *   TypeScript config and an applied migration never changes. ranking-config.test.ts compares
 *   them. The backend merges what is stored over the defaults, so a missing key is harmless.
 * - ranking_periods: one row per (period, category) refreshed at least once: last refresh and
 *   finalization. It is the row each refresh locks (FOR UPDATE), and finalized months
 *   (is_final) are never touched again. Also lists the periods without scanning the rankings.
 * - monthly_rankings: per (period, category, sport, user). sport = 'all' for every sport
 *   together, otherwise a sport slug; `sport_ref` (generated, NULL for 'all') carries the FK
 *   to sports so a plain PK works. rank NULL = scored but not ranked (not eligible, excluded,
 *   inactive or score 0). Competition ranking (1, 2, 2, 4).
 */

export const shorthands = undefined;

/** Frozen copy of RANKING_DEFAULT_CONFIG on 2026-11-28 (ranking-config.test.ts checks it). */
export const RANKING_CONFIG_SEED = {
  general: {
    meetupAttended: { weight: 10, cap: 20 },
    meetupJoined: { weight: 6, cap: 20 },
    meetupSignup: { weight: 3, cap: 20 },
    noShow: { weight: -8, cap: null },
    comment: { weight: 1, cap: 30 },
    photo: { weight: 2, cap: 10 },
    friendship: { weight: 2, cap: 10 },
    groupJoined: { weight: 3, cap: 5 },
    activeDay: { weight: 2, cap: 25 },
  },
  organizers: {
    meetupHeld: { weight: 15, cap: 30 },
    participant: { weight: 3, cap: 150 },
    seriesOccurrence: { weight: 5, cap: 30 },
    lateCancellation: { weight: -10, cap: null },
  },
  eligibility: { minMeetups: 1, minActiveDays: 1 },
};

const PERIOD_CHECK = "period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'";
const CATEGORY_CHECK = "category IN ('general', 'organizers')";

export const up = async (pgm) => {
  pgm.addColumns('profiles', {
    exclude_from_ranking: { type: 'boolean', notNull: true, default: false },
  });

  pgm.createTable('user_activity_days', {
    user_id: { type: 'uuid', notNull: true, references: 'profiles(user_id)', onDelete: 'CASCADE' },
    day: { type: 'date', notNull: true },
  });
  pgm.addConstraint('user_activity_days', 'user_activity_days_pkey', { primaryKey: ['user_id', 'day'] });
  pgm.createIndex('user_activity_days', ['day', 'user_id'], { name: 'user_activity_days_day_idx' });

  pgm.createTable('ranking_config', {
    key: { type: 'text', primaryKey: true, check: "key IN ('general', 'organizers', 'eligibility')" },
    value: { type: 'jsonb', notNull: true, check: "jsonb_typeof(value) = 'object'" },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    updated_by: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
  });
  pgm.sql(`CREATE TRIGGER update_ranking_config_updated_at BEFORE UPDATE ON ranking_config
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`);
  for (const [key, value] of Object.entries(RANKING_CONFIG_SEED)) {
    pgm.sql(`INSERT INTO ranking_config (key, value) VALUES ('${key}', '${JSON.stringify(value)}'::jsonb)`);
  }

  pgm.createTable('ranking_periods', {
    period: { type: 'char(7)', notNull: true },
    category: { type: 'varchar(20)', notNull: true },
    is_final: { type: 'boolean', notNull: true, default: false },
    refreshed_at: { type: 'timestamptz' },
    finalized_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  pgm.addConstraint('ranking_periods', 'ranking_periods_pkey', { primaryKey: ['period', 'category'] });
  pgm.addConstraint('ranking_periods', 'ranking_periods_period_check', { check: PERIOD_CHECK });
  pgm.addConstraint('ranking_periods', 'ranking_periods_category_check', { check: CATEGORY_CHECK });
  pgm.addConstraint('ranking_periods', 'ranking_periods_final_check', {
    check: 'is_final = (finalized_at IS NOT NULL)',
  });
  pgm.sql(`CREATE TRIGGER update_ranking_periods_updated_at BEFORE UPDATE ON ranking_periods
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`);

  pgm.createTable('monthly_rankings', {
    period: { type: 'char(7)', notNull: true },
    category: { type: 'varchar(20)', notNull: true },
    sport: { type: 'varchar(30)', notNull: true, default: 'all' },
    user_id: { type: 'uuid', notNull: true, references: 'profiles(user_id)', onDelete: 'CASCADE' },
    score: { type: 'numeric', notNull: true, default: 0 },
    rank: { type: 'integer', check: 'rank >= 1' },
    breakdown: { type: 'jsonb', notNull: true, default: '{}', check: "jsonb_typeof(breakdown) = 'object'" },
    is_final: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  // 'all' or a catalogue sport: the generated column is NULL for 'all' (no FK check) and the
  // slug otherwise (FK to sports). NO ACTION: a sport with rankings cannot be deleted.
  pgm.sql(`ALTER TABLE monthly_rankings
    ADD COLUMN sport_ref varchar(30) GENERATED ALWAYS AS (NULLIF(sport, 'all')) STORED
    REFERENCES sports (slug)`);
  pgm.addConstraint('monthly_rankings', 'monthly_rankings_pkey', {
    primaryKey: ['period', 'category', 'sport', 'user_id'],
  });
  pgm.addConstraint('monthly_rankings', 'monthly_rankings_category_check', { check: CATEGORY_CHECK });
  pgm.addConstraint('monthly_rankings', 'monthly_rankings_period_fkey', {
    foreignKeys: {
      columns: ['period', 'category'],
      references: 'ranking_periods(period, category)',
      onDelete: 'CASCADE',
    },
  });
  pgm.createIndex('monthly_rankings', ['period', 'category', 'sport', 'rank'], {
    name: 'monthly_rankings_list_idx',
  });
  // Badges: podium positions of finalized months per user.
  pgm.sql(`CREATE INDEX monthly_rankings_badges_idx ON monthly_rankings (user_id, period DESC)
    WHERE is_final AND rank <= 3`);
  pgm.sql(`CREATE TRIGGER update_monthly_rankings_updated_at BEFORE UPDATE ON monthly_rankings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`);

  // The refresh scans a month of comments and photos by date.
  pgm.createIndex('meetup_comments', ['created_at'], { name: 'meetup_comments_created_at_idx' });
  pgm.createIndex('meetup_images', ['created_at'], { name: 'meetup_images_created_at_idx' });
};

export const down = async (pgm) => {
  pgm.dropIndex('meetup_images', ['created_at'], { name: 'meetup_images_created_at_idx' });
  pgm.dropIndex('meetup_comments', ['created_at'], { name: 'meetup_comments_created_at_idx' });
  pgm.dropTable('monthly_rankings');
  pgm.dropTable('ranking_periods');
  pgm.dropTable('ranking_config');
  pgm.dropTable('user_activity_days');
  pgm.dropColumns('profiles', ['exclude_from_ranking']);
};
