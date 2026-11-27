/* eslint-disable camelcase */

/**
 * Rutamigo — meetups block (Block 4): waitlist and list indexes.
 *
 * - meetup_participants.status: `signed_up` (has a seat) or `waitlisted` (queued because the
 *   meetup was full). waitlisted_at orders the queue; it is set exactly when waitlisted
 *   (CHECK). Guests count toward capacity; waitlisted people do not. The backend promotes the
 *   oldest waitlisted person in the same transaction that frees a seat.
 * - Partial index for the queue (meetup_id, waitlisted_at, user_id) WHERE waitlisted.
 * - (meetup_id, status) for the seat counts every list shows.
 * - Keyset index (starts_at, id) for the meetup lists (sorted by start, id as tie-breaker), and
 *   (meetup_id, created_at, id) for the comment pages.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.addColumns('meetup_participants', {
    status: {
      type: 'varchar(12)',
      notNull: true,
      default: 'signed_up',
      check: "status IN ('signed_up', 'waitlisted')",
      comment: 'signed_up = has a seat; waitlisted = queued (does not count toward capacity)',
    },
    waitlisted_at: { type: 'timestamptz', comment: 'Queue order; set only while waitlisted' },
  });
  pgm.addConstraint('meetup_participants', 'meetup_participants_waitlist_consistent', {
    check: "(status = 'waitlisted') = (waitlisted_at IS NOT NULL)",
  });
  pgm.createIndex('meetup_participants', ['meetup_id', 'status'], {
    name: 'meetup_participants_meetup_status_idx',
  });
  pgm.createIndex('meetup_participants', ['meetup_id', 'waitlisted_at', 'user_id'], {
    name: 'meetup_participants_waitlist_idx',
    where: "status = 'waitlisted'",
  });

  pgm.createIndex('meetups', ['starts_at', 'id'], { name: 'meetups_starts_at_id_idx' });
  pgm.createIndex('meetup_comments', ['meetup_id', 'created_at', 'id'], {
    name: 'meetup_comments_keyset_idx',
  });
};

export const down = async (pgm) => {
  pgm.dropIndex('meetup_comments', ['meetup_id', 'created_at', 'id'], { name: 'meetup_comments_keyset_idx' });
  pgm.dropIndex('meetups', ['starts_at', 'id'], { name: 'meetups_starts_at_id_idx' });
  pgm.dropIndex('meetup_participants', ['meetup_id', 'waitlisted_at', 'user_id'], {
    name: 'meetup_participants_waitlist_idx',
  });
  pgm.dropIndex('meetup_participants', ['meetup_id', 'status'], {
    name: 'meetup_participants_meetup_status_idx',
  });
  pgm.dropConstraint('meetup_participants', 'meetup_participants_waitlist_consistent');
  pgm.dropColumns('meetup_participants', ['status', 'waitlisted_at']);
};
