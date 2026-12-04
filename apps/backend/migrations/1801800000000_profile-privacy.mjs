/* eslint-disable camelcase */

/**
 * Rutamigo — privacy settings and account deletion. See docs/features/FEATURE_PRIVACY.md.
 *
 * - profiles.profile_visibility: public | friends. `friends` = non-friends only see name,
 *   avatar, town and sports (the overview says `restricted: true`).
 * - profiles.show_in_people: false = left out of people search / suggestions.
 * - profiles.activity_visibility: public | friends | private. Who sees the meetups the person
 *   goes to (profile overview and the future social feed; lib/privacy.ts).
 * - profiles.friend_requests_from: everyone | shared_groups | nobody, checked when a friend
 *   request is created (403 friend_requests_closed).
 * - profiles.deleted_at: DELETE /api/private/me sets it (with is_active = false and the
 *   personal fields anonymised); the worker job purge-deleted-accounts deletes the account
 *   30 days later. CHECK: a deleted profile is never active. Partial index for that job.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.addColumns('profiles', {
    profile_visibility: {
      type: 'varchar(10)',
      notNull: true,
      default: 'public',
      check: "profile_visibility IN ('public', 'friends')",
    },
    show_in_people: { type: 'boolean', notNull: true, default: true },
    activity_visibility: {
      type: 'varchar(10)',
      notNull: true,
      default: 'public',
      check: "activity_visibility IN ('public', 'friends', 'private')",
    },
    friend_requests_from: {
      type: 'varchar(15)',
      notNull: true,
      default: 'everyone',
      check: "friend_requests_from IN ('everyone', 'shared_groups', 'nobody')",
    },
    deleted_at: {
      type: 'timestamptz',
      comment: 'Account deletion requested (anonymised); purged 30 days later by the worker',
    },
  });
  pgm.addConstraint('profiles', 'profiles_deleted_inactive', {
    check: 'deleted_at IS NULL OR NOT is_active',
  });
  pgm.createIndex('profiles', 'deleted_at', {
    name: 'profiles_deleted_at_idx',
    where: 'deleted_at IS NOT NULL',
  });
};

export const down = async (pgm) => {
  pgm.dropIndex('profiles', 'deleted_at', { name: 'profiles_deleted_at_idx' });
  pgm.dropConstraint('profiles', 'profiles_deleted_inactive');
  pgm.dropColumns('profiles', [
    'profile_visibility',
    'show_in_people',
    'activity_visibility',
    'friend_requests_from',
    'deleted_at',
  ]);
};
