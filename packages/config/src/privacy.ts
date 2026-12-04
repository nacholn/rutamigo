import type { MeetupSummary } from './meetups';

/**
 * Privacy settings of a profile (docs/features/FEATURE_PRIVACY.md), shared by backend and web.
 *
 * - profileVisibility: who sees the full profile. `friends` = everyone else gets only name,
 *   avatar, town and sports (`restricted: true` in the overview).
 * - showInPeople: false = left out of people search and suggestions (a direct link still works,
 *   subject to profileVisibility).
 * - activityVisibility: who sees the meetups the person goes to (profile / overview and the
 *   future social feed).
 * - friendRequestsFrom: who can send them a friend request (`shared_groups` = people with at
 *   least one active group membership in common).
 */

export const PROFILE_VISIBILITIES = ['public', 'friends'] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

export const ACTIVITY_VISIBILITIES = ['public', 'friends', 'private'] as const;
export type ActivityVisibility = (typeof ACTIVITY_VISIBILITIES)[number];

export const FRIEND_REQUEST_POLICIES = ['everyone', 'shared_groups', 'nobody'] as const;
export type FriendRequestPolicy = (typeof FRIEND_REQUEST_POLICIES)[number];

export interface PrivacySettings {
  profileVisibility: ProfileVisibility;
  showInPeople: boolean;
  activityVisibility: ActivityVisibility;
  friendRequestsFrom: FriendRequestPolicy;
}

/** The column defaults of migration 1801800000000_profile-privacy. */
export const PRIVACY_DEFAULTS: PrivacySettings = {
  profileVisibility: 'public',
  showInPeople: true,
  activityVisibility: 'public',
  friendRequestsFrom: 'everyone',
};

export type PrivacySettingsPatch = Partial<PrivacySettings>;

export type PrivacyFieldError = {
  ok: false;
  /** The setting, `body`, or the unknown key that was sent. */
  field: string;
  code: 'invalid_body' | 'unknown_field' | 'invalid' | 'empty';
};

export type PrivacyParseResult = { ok: true; value: PrivacySettingsPatch } | PrivacyFieldError;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const oneOf =
  <T extends string>(list: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === 'string' && (list as readonly string[]).includes(value);

const VALIDATORS: { [K in keyof PrivacySettings]: (value: unknown) => value is PrivacySettings[K] } = {
  profileVisibility: oneOf(PROFILE_VISIBILITIES),
  showInPeople: (value: unknown): value is boolean => typeof value === 'boolean',
  activityVisibility: oneOf(ACTIVITY_VISIBILITIES),
  friendRequestsFrom: oneOf(FRIEND_REQUEST_POLICIES),
};

/**
 * Validates a partial PATCH body. Unknown keys are rejected (`unknown_field`, with the key in
 * `field`), so a typo never looks like a saved setting. At least one field is required.
 */
export function parsePrivacySettingsPatch(value: unknown): PrivacyParseResult {
  if (!isPlainObject(value)) return { ok: false, field: 'body', code: 'invalid_body' };
  const patch: PrivacySettingsPatch = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!(key in VALIDATORS)) {
      return { ok: false, field: key, code: 'unknown_field' };
    }
    const field = key as keyof PrivacySettings;
    if (!VALIDATORS[field](raw)) return { ok: false, field, code: 'invalid' };
    (patch as Record<string, unknown>)[field] = raw;
  }
  if (Object.keys(patch).length === 0) return { ok: false, field: 'body', code: 'empty' };
  return { ok: true, value: patch };
}

// ── Account deletion ────────────────────────────────────────────────────────────

/**
 * DELETE /api/private/me needs `{ confirm: DELETE_ACCOUNT_CONFIRMATION }`, exactly (case
 * sensitive). Locale-independent on purpose: the web asks the person to type it whatever the
 * language of the UI.
 */
export const DELETE_ACCOUNT_CONFIRMATION = 'DELETE';

/**
 * Name stored on a deleted profile. Deleted people can still show up as the author of old
 * content (comments, chat messages, past meetups) until the purge; the web compares the name
 * with this constant (or uses the `deleted` flags the API returns) and shows a translated label.
 */
export const DELETED_USER_NAME = 'Deleted user';

/** Days between the deletion request and the purge of the account (worker `purge-deleted-accounts`). */
export const ACCOUNT_PURGE_AFTER_DAYS = 30;

/** Domain of the placeholder email of deleted profiles (`deleted+<userId>@rutamigo.invalid`). */
export const DELETED_EMAIL_DOMAIN = 'rutamigo.invalid';

export const deletedUserEmail = (userId: string): string => `deleted+${userId}@${DELETED_EMAIL_DOMAIN}`;

/**
 * `cancellation_reason` of the upcoming meetups cancelled because their organiser deleted the
 * account; also `data.reasonCode` of the `meetup_cancelled` notifications and chat system
 * messages. A code, not a sentence: the web shows a translated text for it.
 */
export const ORGANIZER_DELETED_CANCELLATION_REASON = 'organizer_account_deleted';

// ── Activity in the overview ────────────────────────────────────────────────────

/**
 * Meetups a person goes to (signed up), as shown in their profile to someone else. Only meetups
 * the viewer may see anyway, capped at USER_ACTIVITY_LIMIT each. null in the overview when
 * activityVisibility hides it from the viewer (or the profile is restricted).
 */
export interface UserActivity {
  upcoming: MeetupSummary[];
  recent: MeetupSummary[];
}

export const USER_ACTIVITY_LIMIT = 5;

// ── Data export ─────────────────────────────────────────────────────────────────

/** Version of the GET /api/private/me/export document; bump it when the shape changes. */
export const ACCOUNT_EXPORT_VERSION = 1;

/**
 * The JSON file of GET /api/private/me/export (not wrapped in the API envelope). Sections are
 * plain records in camelCase; ids are UUIDs and dates ISO instants.
 */
export interface AccountExport {
  exportVersion: number;
  generatedAt: string;
  profile: {
    userId: string;
    email: string;
    name: string;
    bio: string | null;
    avatarPathBase: string | null;
    dateOfBirth: string | null;
    sex: string | null;
    locale: string;
    municipality: { id: string; name: string; provinceName: string } | null;
    acceptedTermsAt: string | null;
    lastLoginAt: string | null;
    createdAt: string;
  };
  sports: {
    sport: string;
    level: string;
    disciplines: string[];
    paceSecPerKm: number | null;
    attributes: Record<string, unknown>;
    isPrimary: boolean;
  }[];
  privacy: PrivacySettings;
  notificationPreferences: Record<string, unknown>;
  friends: { userId: string; name: string; since: string }[];
  friendRequests: {
    id: string;
    direction: 'sent' | 'received';
    otherUserId: string;
    otherName: string;
    status: string;
    createdAt: string;
    respondedAt: string | null;
  }[];
  blockedUsers: { userId: string; name: string; blockedAt: string }[];
  groups: { groupId: string; slug: string; name: string; role: string; status: string; joinedAt: string | null }[];
  meetupsOrganized: {
    meetupId: string;
    slug: string;
    title: string;
    sport: string;
    startsAt: string;
    status: string;
    createdAt: string;
  }[];
  meetupsAttended: {
    meetupId: string;
    slug: string;
    title: string;
    sport: string;
    startsAt: string;
    meetupStatus: string;
    participantStatus: string;
    attendanceStatus: string;
    joinedAt: string;
  }[];
  routesCreated: { routeId: string; slug: string; title: string; distanceKm: number | null; createdAt: string }[];
  chatMessages: {
    id: string;
    conversationId: string;
    conversationKind: string;
    body: string | null;
    imagePathBase: string | null;
    createdAt: string;
    editedAt: string | null;
    deletedAt: string | null;
  }[];
  meetupComments: { id: string; meetupId: string; content: string; createdAt: string; updatedAt: string }[];
}
