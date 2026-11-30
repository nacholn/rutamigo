/* eslint-disable camelcase */

/**
 * Group lists `sort=members`: ORDER BY member_count DESC, name, id over active groups, with a
 * keyset on the same columns. A partial index in that exact order serves both the sort and the
 * cursor (inactive groups never appear in a list).
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.sql(
    'CREATE INDEX groups_member_count_sort_idx ON groups (member_count DESC, name, id) WHERE is_active'
  );
};

export const down = async (pgm) => {
  pgm.sql('DROP INDEX IF EXISTS groups_member_count_sort_idx');
};
