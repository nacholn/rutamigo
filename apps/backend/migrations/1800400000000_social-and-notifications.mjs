/* eslint-disable camelcase */

/**
 * Rutamigo — social block (friendship requests, friendships, blocking) and notifications.
 *
 * - notifications: store only the type and references (actor, related entity, `data`); the web
 *   renders the translated text from the type, so `title` and `message` become optional and a
 *   `data jsonb` object carries any extra values (e.g. a meetup title snapshot).
 * - friend_requests.responded_at: when the addressee accepted or rejected it. Drives the
 *   30-day cooldown after a rejection. Existing answered rows take their updated_at.
 * - Keyset-friendly indexes for the pending inbox / outbox, the cooldown lookup and the
 *   "who blocked whom" listing.
 *
 * friendships keeps one row per direction (A→B and B→A), so "friends of X" is `user_id = X`.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  // ── Notifications ──────────────────────────────────────────────────────────────
  pgm.alterColumn('notifications', 'title', { notNull: false });
  pgm.alterColumn('notifications', 'message', { notNull: false });
  pgm.addColumn('notifications', {
    data: {
      type: 'jsonb',
      notNull: true,
      default: '{}',
      comment: 'Extra values for the type (no translated text: the web renders it)',
    },
  });
  pgm.addConstraint('notifications', 'notifications_data_is_object', {
    check: "jsonb_typeof(data) = 'object'",
  });
  pgm.createIndex('notifications', ['related_type', 'related_id'], {
    name: 'notifications_related_idx',
  });

  // ── Friend requests ────────────────────────────────────────────────────────────
  pgm.addColumn('friend_requests', {
    responded_at: { type: 'timestamptz', comment: 'When it was accepted or rejected' },
  });
  pgm.sql("UPDATE friend_requests SET responded_at = updated_at WHERE status <> 'pending'");
  pgm.addConstraint('friend_requests', 'friend_requests_responded_when_answered', {
    check: "(status = 'pending') = (responded_at IS NULL)",
  });

  // Pending inbox / outbox, newest first (keyset on created_at, id).
  pgm.sql(`CREATE INDEX friend_requests_pending_received_idx
           ON friend_requests (addressee_id, created_at DESC, id DESC) WHERE status = 'pending'`);
  pgm.sql(`CREATE INDEX friend_requests_pending_sent_idx
           ON friend_requests (requester_id, created_at DESC, id DESC) WHERE status = 'pending'`);
  // Cooldown: last answered request from A to B.
  pgm.sql(`CREATE INDEX friend_requests_answered_pair_idx
           ON friend_requests (requester_id, addressee_id, created_at DESC) WHERE status <> 'pending'`);
  // Superseded by the pending_received index.
  pgm.dropIndex('friend_requests', ['addressee_id', 'status']);

  // ── Blocks ─────────────────────────────────────────────────────────────────────
  pgm.sql(
    'CREATE INDEX blocked_users_blocker_created_idx ON blocked_users (blocker_id, created_at DESC, blocked_id DESC)'
  );
};

export const down = async (pgm) => {
  pgm.sql('DROP INDEX blocked_users_blocker_created_idx');

  pgm.createIndex('friend_requests', ['addressee_id', 'status']);
  pgm.sql('DROP INDEX friend_requests_answered_pair_idx');
  pgm.sql('DROP INDEX friend_requests_pending_sent_idx');
  pgm.sql('DROP INDEX friend_requests_pending_received_idx');
  pgm.dropConstraint('friend_requests', 'friend_requests_responded_when_answered');
  pgm.dropColumn('friend_requests', 'responded_at');

  pgm.dropIndex('notifications', ['related_type', 'related_id'], {
    name: 'notifications_related_idx',
  });
  pgm.dropConstraint('notifications', 'notifications_data_is_object');
  pgm.dropColumn('notifications', 'data');
  // Rows created without text get the type as a placeholder so NOT NULL can come back.
  pgm.sql('UPDATE notifications SET title = type WHERE title IS NULL');
  pgm.sql("UPDATE notifications SET message = '' WHERE message IS NULL");
  pgm.alterColumn('notifications', 'message', { notNull: true });
  pgm.alterColumn('notifications', 'title', { notNull: true });
};
