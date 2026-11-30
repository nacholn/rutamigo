/* eslint-disable camelcase */

/**
 * Rutamigo — Web Push delivery (Block 7b). See docs/features/FEATURE_PUSH.md.
 *
 * - push_outbox: one row per (notification, recipient) to push, written by notify() in the same
 *   statement that stores the notification (only for recipients with `push` on for the type and
 *   at least one device). The worker job `push-send` claims due rows (`FOR UPDATE SKIP LOCKED`),
 *   renders the text in the recipient's locale from the notification row at send time and sends
 *   to every device. `next_attempt_at` NULL = finished (sent or given up); `sent_at` is set when at
 *   least one device accepted it. At most ONE pending row per notification (partial UNIQUE): a
 *   collapsed notification that is pushed again while its previous push is still pending just
 *   refreshes that row. CASCADE from notifications and profiles: a deleted notification is never
 *   pushed.
 * - push_subscriptions: index (user_id, updated_at DESC) for the device cap per account; the
 *   existing UNIQUE(endpoint) is the upsert key.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.createTable('push_outbox', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: { type: 'uuid', notNull: true, references: 'profiles(user_id)', onDelete: 'CASCADE' },
    notification_id: { type: 'uuid', notNull: true, references: 'notifications(id)', onDelete: 'CASCADE' },
    payload: {
      type: 'jsonb',
      notNull: true,
      default: pgm.func("'{}'::jsonb"),
      comment: 'Enqueue: {}. Worker: what was sent last, plus retrySubscriptionIds while retrying',
    },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    attempts: { type: 'smallint', notNull: true, default: 0 },
    next_attempt_at: {
      type: 'timestamptz',
      default: pgm.func('NOW()'),
      comment: 'Due time while pending; NULL once finished (sent or given up)',
    },
    sent_at: { type: 'timestamptz' },
    error: { type: 'text' },
  });
  pgm.addConstraint('push_outbox', 'push_outbox_payload_object', { check: "jsonb_typeof(payload) = 'object'" });
  pgm.addConstraint('push_outbox', 'push_outbox_attempts_range', { check: 'attempts >= 0' });
  // Claim order of the worker (pending rows only).
  pgm.sql(
    'CREATE INDEX push_outbox_due_idx ON push_outbox (next_attempt_at) WHERE next_attempt_at IS NOT NULL'
  );
  // One pending push per notification (notify's ON CONFLICT target).
  pgm.sql(
    'CREATE UNIQUE INDEX push_outbox_pending_notification_idx ON push_outbox (notification_id) WHERE next_attempt_at IS NOT NULL'
  );
  pgm.createIndex('push_outbox', 'created_at', { name: 'push_outbox_created_at_idx' });
  pgm.createIndex('push_outbox', 'user_id', { name: 'push_outbox_user_id_idx' });

  pgm.createIndex('push_subscriptions', ['user_id', { name: 'updated_at', sort: 'DESC' }], {
    name: 'push_subscriptions_user_updated_idx',
  });
};

export const down = async (pgm) => {
  pgm.dropIndex('push_subscriptions', [], { name: 'push_subscriptions_user_updated_idx' });
  pgm.dropTable('push_outbox');
};
