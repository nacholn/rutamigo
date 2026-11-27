/* eslint-disable camelcase */

/**
 * Rutamigo — notifications (Block 7).
 *
 * - CHECK on notifications.type with every value of NOTIFICATION_TYPES (@rutamigo/config) at
 *   the time of writing. The list is a frozen snapshot exported below: a migration cannot import
 *   the TypeScript config, and an applied migration must never change. A backend test
 *   (notification-types-migration.test.ts) imports the latest migration that exports
 *   NOTIFICATION_TYPES and fails if it differs from the config. Adding a type = a new migration
 *   that drops and recreates `notifications_type_check` and exports the full new list.
 * - Read state: `is_read` and `read_at` always agree (backfill + CHECK).
 * - Keyset indexes for the inbox, newest first: (user_id, created_at DESC, id DESC) and the same
 *   partial on unread rows (unread badge, unreadOnly list, collapsing lookup). They replace
 *   (user_id, is_read, created_at DESC).
 */

export const shorthands = undefined;

/** Snapshot of NOTIFICATION_TYPES (packages/config/src/social.ts) on 2026-11-27. */
export const NOTIFICATION_TYPES = [
  'friend_request',
  'friend_accepted',
  'group_join_request',
  'group_join_approved',
  'group_role_changed',
  'group_invitation',
  'group_suggestion_approved',
  'group_suggestion_rejected',
  'meetup_participant_joined',
  'meetup_waitlist_promoted',
  'meetup_updated',
  'meetup_cancelled',
  'meetup_reactivated',
  'meetup_comment',
];

const typeList = () => {
  for (const type of NOTIFICATION_TYPES) {
    if (!/^[a-z][a-z0-9_]*$/.test(type)) throw new Error(`Invalid notification type: ${type}`);
  }
  return NOTIFICATION_TYPES.map((t) => `'${t}'`).join(', ');
};

export const up = async (pgm) => {
  pgm.addConstraint('notifications', 'notifications_type_check', {
    check: `type IN (${typeList()})`,
  });
  pgm.sql(
    "COMMENT ON COLUMN notifications.type IS 'NOTIFICATION_TYPES of @rutamigo/config (CHECK notifications_type_check)'"
  );

  pgm.sql('UPDATE notifications SET read_at = created_at WHERE is_read AND read_at IS NULL');
  pgm.sql('UPDATE notifications SET is_read = true WHERE NOT is_read AND read_at IS NOT NULL');
  pgm.addConstraint('notifications', 'notifications_read_state', {
    check: 'is_read = (read_at IS NOT NULL)',
  });

  pgm.sql(
    'CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC, id DESC)'
  );
  pgm.sql(
    'CREATE INDEX notifications_user_unread_idx ON notifications (user_id, created_at DESC, id DESC) WHERE NOT is_read'
  );
  pgm.sql('DROP INDEX notifications_user_id_is_read_created_at_index');
};

export const down = async (pgm) => {
  pgm.createIndex('notifications', ['user_id', 'is_read', { name: 'created_at', sort: 'DESC' }]);
  pgm.sql('DROP INDEX notifications_user_unread_idx');
  pgm.sql('DROP INDEX notifications_user_created_idx');
  pgm.dropConstraint('notifications', 'notifications_read_state');
  pgm.sql(
    "COMMENT ON COLUMN notifications.type IS 'NOTIFICATION_TYPES in the backend (no CHECK: new types need no migration)'"
  );
  pgm.dropConstraint('notifications', 'notifications_type_check');
};
