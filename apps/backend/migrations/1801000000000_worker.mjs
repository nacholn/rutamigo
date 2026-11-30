/* eslint-disable camelcase */

/**
 * Rutamigo — worker (Block 6): job bookkeeping, meetup reminders and four new notification types.
 *
 * - job_runs: one row per scheduler run (ok | error | skipped) with a small JSON summary. The
 *   `job-runs-prune` job keeps the newest N per job. Index (job_name, started_at DESC).
 * - worker_heartbeats: one row per worker process (worker_id = container hostname), refreshed
 *   every few seconds; `worker:health` (the Docker healthcheck) reads its own row.
 * - meetup_participants.reminder_24h_sent_at / reminder_2h_sent_at: the reminder markers of the
 *   `meetup-reminders` job (set before notifying, so each window is sent at most once per
 *   schedule). The old reminder_push_sent_at / reminder_email_sent_at (channel markers ported
 *   from Bicicita) stay unused.
 * - notifications_type_check recreated with meetup_reminder and the three chat types (message,
 *   group_message, meetup_message), added now so the chat block needs no migration. As in
 *   1800800000000_notifications.mjs the list is a frozen snapshot exported below: a migration
 *   cannot import the TypeScript config, and an applied migration must never change. The test
 *   notification-config.test.ts imports the latest migration that exports NOTIFICATION_TYPES and
 *   fails if it differs from the config. Adding a type = a new migration that drops and
 *   recreates `notifications_type_check` and exports the full new list.
 */

export const shorthands = undefined;

/** Snapshot of NOTIFICATION_TYPES (packages/config/src/social.ts) on 2026-11-28. */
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
  'meetup_reminder',
  'message',
  'group_message',
  'meetup_message',
];

/** The list of 1800800000000_notifications.mjs, restored by `down`. */
const PREVIOUS_NOTIFICATION_TYPES = NOTIFICATION_TYPES.filter(
  (t) => !['meetup_reminder', 'message', 'group_message', 'meetup_message'].includes(t)
);

const typeList = (types) => {
  for (const type of types) {
    if (!/^[a-z][a-z0-9_]*$/.test(type)) throw new Error(`Invalid notification type: ${type}`);
  }
  return types.map((t) => `'${t}'`).join(', ');
};

const recreateTypeCheck = (pgm, types) => {
  pgm.dropConstraint('notifications', 'notifications_type_check');
  pgm.addConstraint('notifications', 'notifications_type_check', {
    check: `type IN (${typeList(types)})`,
  });
};

export const up = async (pgm) => {
  pgm.createTable('job_runs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    job_name: { type: 'varchar(64)', notNull: true },
    worker_id: { type: 'varchar(128)' },
    started_at: { type: 'timestamptz', notNull: true },
    finished_at: { type: 'timestamptz', notNull: true },
    status: { type: 'varchar(10)', notNull: true, check: "status IN ('ok', 'error', 'skipped')" },
    summary: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    error: { type: 'text' },
  });
  pgm.addConstraint('job_runs', 'job_runs_summary_object', { check: "jsonb_typeof(summary) = 'object'" });
  pgm.addConstraint('job_runs', 'job_runs_finished_after_start', { check: 'finished_at >= started_at' });
  pgm.addConstraint('job_runs', 'job_runs_error_state', {
    check: "(status = 'error') = (error IS NOT NULL)",
  });
  pgm.sql('CREATE INDEX job_runs_name_started_idx ON job_runs (job_name, started_at DESC, id DESC)');

  pgm.createTable('worker_heartbeats', {
    worker_id: { type: 'varchar(128)', primaryKey: true },
    started_at: { type: 'timestamptz', notNull: true },
    beat_at: { type: 'timestamptz', notNull: true },
    version: { type: 'varchar(64)' },
  });

  pgm.addColumns('meetup_participants', {
    reminder_24h_sent_at: { type: 'timestamptz' },
    reminder_2h_sent_at: { type: 'timestamptz' },
  });

  recreateTypeCheck(pgm, NOTIFICATION_TYPES);
};

export const down = async (pgm) => {
  pgm.sql(
    `DELETE FROM notifications WHERE type NOT IN (${typeList(PREVIOUS_NOTIFICATION_TYPES)})`
  );
  recreateTypeCheck(pgm, PREVIOUS_NOTIFICATION_TYPES);
  pgm.dropColumns('meetup_participants', ['reminder_24h_sent_at', 'reminder_2h_sent_at']);
  pgm.dropTable('worker_heartbeats');
  pgm.dropTable('job_runs');
};
