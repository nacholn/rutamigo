import {
  SPORT_PRIMARY_METRIC,
  formatPace,
  paceToSpeedKmh,
  type Relationship,
  type SportSlug,
} from '@rutamigo/config';
import type { ApiResult } from './api';

/**
 * The one action that moves a relationship forward, shown in the profile's subfooter:
 * none → add, pending_outgoing → cancel, pending_incoming → accept/reject, friends → message,
 * blocked_by_me → unblock, self → edit profile. `blocked_me` never reaches the web (404).
 */
export type PrimaryRelationshipAction = 'edit' | 'add' | 'cancel' | 'respond' | 'message' | 'unblock' | null;

export function primaryRelationshipAction(relationship: Relationship): PrimaryRelationshipAction {
  switch (relationship) {
    case 'self':
      return 'edit';
    case 'none':
      return 'add';
    case 'pending_outgoing':
      return 'cancel';
    case 'pending_incoming':
      return 'respond';
    case 'friends':
      return 'message';
    case 'blocked_by_me':
      return 'unblock';
    default:
      return null;
  }
}

/** Secondary (destructive) actions at the foot of the profile, behind a ConfirmDialog. */
export function secondaryRelationshipActions(relationship: Relationship): ('remove' | 'block')[] {
  if (relationship === 'self' || relationship === 'blocked_by_me' || relationship === 'blocked_me') return [];
  return relationship === 'friends' ? ['remove', 'block'] : ['block'];
}

/** Keys under `social.errors` (messages/*.json). */
export type SocialErrorKey =
  | 'cooldown'
  | 'alreadyFriends'
  | 'notAvailable'
  | 'notPending'
  | 'noProfile'
  | 'self'
  | 'requestsClosed'
  | 'network'
  | 'generic';

const REASON_KEYS: Record<string, SocialErrorKey> = {
  friend_request_cooldown: 'cooldown',
  already_friends: 'alreadyFriends',
  user_not_available: 'notAvailable',
  not_pending: 'notPending',
  no_profile: 'noProfile',
  self: 'self',
  // 403: their privacy setting `friendRequestsFrom` does not let you (FEATURE_PRIVACY.md).
  friend_requests_closed: 'requestsClosed',
};

/** `details.reason` of a failed social call ('friend_request_cooldown', 'not_pending'…). */
export function socialErrorReason(result: ApiResult<unknown>): string | null {
  if (result.ok) return null;
  const details = result.details as { reason?: unknown } | undefined;
  return typeof details?.reason === 'string' ? details.reason : null;
}

/** Maps a failed social call to its translated message key. */
export function socialErrorKey(result: ApiResult<unknown>): SocialErrorKey {
  if (result.ok) return 'generic';
  const reason = socialErrorReason(result);
  if (reason && REASON_KEYS[reason]) return REASON_KEYS[reason];
  if (result.status === 404) return 'notAvailable';
  if (result.error === 'network' || result.status === 0) return 'network';
  return 'generic';
}

/** The cooldown's end (ISO) of a 429 friend_request_cooldown, or null. */
export function cooldownRetryAfter(result: ApiResult<unknown>): string | null {
  if (result.ok) return null;
  const details = result.details as { retryAfter?: unknown } | undefined;
  return typeof details?.retryAfter === 'string' ? details.retryAfter : null;
}

/**
 * How a sport's stored s/km reads: pace "5:30" (/km) for running and trail, km/h for cycling,
 * nothing for trekking (its metric is duration) or when unset.
 */
export function sportMetric(
  sport: SportSlug,
  paceSecPerKm: number | null
): { kind: 'pace' | 'speed'; value: string } | null {
  if (paceSecPerKm === null) return null;
  const metric = SPORT_PRIMARY_METRIC[sport];
  if (metric === 'pace') return { kind: 'pace', value: formatPace(paceSecPerKm) };
  if (metric === 'speed') return { kind: 'speed', value: String(paceToSpeedKmh(paceSecPerKm)) };
  return null;
}

/** Literal sport tints for avatars (Tailwind finds them here). */
export const SPORT_AVATAR_TINT: Record<SportSlug, string> = {
  running: 'bg-sport-running-soft text-sport-running-strong',
  trail: 'bg-sport-trail-soft text-sport-trail-strong',
  trekking: 'bg-sport-trekking-soft text-sport-trekking-strong',
  cycling: 'bg-sport-cycling-soft text-sport-cycling-strong',
};

export const NEUTRAL_AVATAR_TINT = 'bg-secondary-soft text-secondary';

export const avatarTint = (sport: SportSlug | null): string => (sport ? SPORT_AVATAR_TINT[sport] : NEUTRAL_AVATAR_TINT);

/** Contacts tabs (`?tab=`). */
export const CONTACTS_TABS = ['friends', 'requests', 'blocked'] as const;
export type ContactsTab = (typeof CONTACTS_TABS)[number];

export function readContactsTab(value: string | null | undefined): ContactsTab {
  return CONTACTS_TABS.includes(value as ContactsTab) ? (value as ContactsTab) : 'friends';
}

export type RequestsDirection = 'received' | 'sent';

export function readRequestsDirection(value: string | null | undefined): RequestsDirection {
  return value === 'sent' ? 'sent' : 'received';
}
