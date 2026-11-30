/**
 * Social graph rules shared by backend and web: friendship requests, relationships between two
 * people and the notification types the social block creates.
 */

/** After a rejected request the same person cannot ask again for this many days. */
export const FRIEND_REQUEST_COOLDOWN_DAYS = 30;

export const FRIEND_REQUEST_STATUSES = ['pending', 'accepted', 'rejected'] as const;
export type FriendRequestStatus = (typeof FRIEND_REQUEST_STATUSES)[number];

export const FRIEND_REQUEST_DIRECTIONS = ['received', 'sent'] as const;
export type FriendRequestDirection = (typeof FRIEND_REQUEST_DIRECTIONS)[number];

export const FRIEND_REQUEST_ACTIONS = ['accept', 'reject'] as const;
export type FriendRequestAction = (typeof FRIEND_REQUEST_ACTIONS)[number];

/**
 * How the viewer relates to another person. `blocked_me` exists for completeness, but the API
 * never returns it: someone who blocked you is simply "not available" (404).
 */
export const RELATIONSHIPS = [
  'self',
  'friends',
  'pending_incoming',
  'pending_outgoing',
  'blocked_by_me',
  'blocked_me',
  'none',
] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

/** Block state between the viewer and another person (blocked_by_me wins if both blocked). */
export type BlockState = 'none' | 'blocked_by_me' | 'blocked_me';

/**
 * Notification types. The database stores only the type and references (actor, related
 * entity, data); the web renders the translated text from the type. Every event has its own
 * type. Adding one needs: a default + category in notifications.ts, and a new migration that
 * recreates `notifications_type_check` exporting the full NOTIFICATION_TYPES list (a test
 * compares the latest such migration with this list).
 */
export const NOTIFICATION_TYPES = [
  'friend_request',
  'friend_accepted',
  // Groups (Block 3)
  'group_join_request',
  'group_join_approved',
  'group_role_changed',
  'group_invitation',
  'group_suggestion_approved',
  'group_suggestion_rejected',
  // Meetups (Block 4)
  'meetup_participant_joined',
  'meetup_waitlist_promoted',
  'meetup_updated',
  'meetup_cancelled',
  'meetup_reactivated',
  'meetup_comment',
  // Worker (Block 6)
  'meetup_reminder',
  // Chat (added with Block 6 so the chat block needs no migration)
  'message',
  'group_message',
  'meetup_message',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
