import {
  GROUP_NEAR_DEFAULT_RADIUS_KM,
  isLevel,
  isMunicipalityId,
  isSportSlug,
  publicPath,
  type GroupFieldError,
  type GroupMembership,
  type GroupSort,
  type GroupSport,
  type JoinPolicy,
  type ShowJoinConfirmation,
  type SportSlug,
} from '@rutamigo/config';
import type { ApiResult } from './api';

/**
 * Groups on the web (docs/features/FEATURE_GROUPS.md, "Web"): tabs, filters, the membership
 * state machine behind the group page's subfooter, and error-code translation.
 */

// ── Paths ──────────────────────────────────────────────────────────────────────

export const privateGroupPath = (locale: string, slug: string) => `/${locale}/private/groups/${encodeURIComponent(slug)}`;
export const publicGroupPath = (locale: string, slug: string) => publicPath(locale, 'groups', slug);

// ── Groups page tabs ───────────────────────────────────────────────────────────

export const GROUPS_TABS = ['mine', 'discover'] as const;
export type GroupsTab = (typeof GROUPS_TABS)[number];

export function readGroupsTab(value: string | null | undefined): GroupsTab {
  return value === 'discover' ? 'discover' : 'mine';
}

/** Members page tabs (`?tab=requests` is the join-request notification's target). */
export const GROUP_MEMBERS_TABS = ['active', 'requests', 'invitations'] as const;
export type GroupMembersTab = (typeof GROUP_MEMBERS_TABS)[number];

/** Requests and invitations are for owners and admins only; everyone else sees Active. */
export function readGroupMembersTab(value: string | null | undefined, isManager: boolean): GroupMembersTab {
  if (!isManager) return 'active';
  return (GROUP_MEMBERS_TABS as readonly string[]).includes(value ?? '') ? (value as GroupMembersTab) : 'active';
}

// ── Search filters ─────────────────────────────────────────────────────────────

/**
 * Query-string filters of the group search ('' = any). `municipality` is an INE code; `area`
 * says how it applies: '' = that town, 'near' = within `radius` km, 'province' = its province.
 */
export const GROUP_FILTER_DEFAULTS = {
  q: '',
  sport: '',
  discipline: '',
  level: '',
  municipality: '',
  area: '',
  radius: '',
};
export type GroupFilterValues = typeof GROUP_FILTER_DEFAULTS;

export const GROUP_AREAS = ['', 'near', 'province'] as const;
export type GroupArea = (typeof GROUP_AREAS)[number];

export const GROUP_RADIUS_OPTIONS = [10, 25, 50, 100, 200] as const;

/** A radius from the URL, or the API default when missing or not one of the options. */
export function readRadius(value: string): number {
  const n = Number(value);
  return (GROUP_RADIUS_OPTIONS as readonly number[]).includes(n) ? n : GROUP_NEAR_DEFAULT_RADIUS_KM;
}

/** The applied filters as GET /api/{public,private}/groups params (invalid values dropped). */
export function groupSearchParams(filters: GroupFilterValues): Record<string, string> {
  const params: Record<string, string> = {};
  const q = filters.q.trim();
  if (q) params.q = q.slice(0, 100);
  const sport = isSportSlug(filters.sport) ? filters.sport : null;
  if (sport) params.sport = sport;
  if (sport && filters.discipline) params.discipline = filters.discipline;
  if (isLevel(filters.level)) params.level = filters.level;
  if (isMunicipalityId(filters.municipality)) {
    if (filters.area === 'near') {
      params.near = filters.municipality;
      params.radiusKm = String(readRadius(filters.radius));
    } else if (filters.area === 'province') {
      params.provinceCode = filters.municipality.slice(0, 2);
    } else {
      params.municipalityId = filters.municipality;
    }
  }
  return params;
}

// ── Sort (Discover) ──────────────────────────────────────────────────────────────

/**
 * Order of the Discover list, kept in the URL as `?sort=members` (name is the default and
 * leaves the param out). Not one of the filters: it does not count as "filters applied".
 */
export const GROUP_SORTS = ['name', 'members'] as const satisfies readonly GroupSort[];
export const GROUP_SORT_PARAM = 'sort';

export function readGroupSort(value: string | null | undefined): GroupSort {
  return value === 'members' ? 'members' : 'name';
}

/** The applied filters plus `sort=members` when chosen (the API default is by name). */
export function groupListParams(filters: GroupFilterValues, sort: GroupSort): Record<string, string> {
  const params = groupSearchParams(filters);
  if (sort === 'members') params.sort = 'members';
  return params;
}

// ── Membership state machine ───────────────────────────────────────────────────

/**
 * The one thing the group page's subfooter offers:
 * - `member`: an active member (Chat + Create meetup; owners and admins also Manage)
 * - `respond_invitation`: a pending invitation (Accept / Decline) — wins over a pending request
 * - `cancel_request`: asked to join an approval group, waiting
 * - `request`: not a member of an approval group
 * - `join`: not a member of an open group
 */
export type GroupPrimaryAction = 'member' | 'respond_invitation' | 'cancel_request' | 'request' | 'join';

export interface GroupMembershipView {
  membership: GroupMembership | null;
  joinPolicy: JoinPolicy;
  pendingInvitationId?: string | null;
}

export function groupPrimaryAction(group: GroupMembershipView): GroupPrimaryAction {
  if (group.membership?.status === 'active') return 'member';
  if (group.pendingInvitationId) return 'respond_invitation';
  if (group.membership?.status === 'pending') return 'cancel_request';
  return group.joinPolicy === 'approval' ? 'request' : 'join';
}

/** localStorage key (lib/storage) of "don't ask again" for `ask` join confirmations. */
export const JOIN_CONFIRM_SKIP_KEY = 'group_join_skip_confirm';

/** `always` → dialog every time; `ask` → dialog unless "don't ask again" was ticked; `none` → join now. */
export function shouldConfirmJoin(setting: ShowJoinConfirmation, skipStored: boolean): boolean {
  if (setting === 'always') return true;
  if (setting === 'ask') return !skipStored;
  return false;
}

// ── Sports ─────────────────────────────────────────────────────────────────────

/** The primary sport of a group (first one when none is marked). */
export function primaryGroupSport(sports: readonly GroupSport[] | undefined): SportSlug | null {
  if (!sports?.length) return null;
  return (sports.find((s) => s.isPrimary) ?? sports[0])!.sport;
}

/** Primary first, then the catalogue order the API returns. */
export function sortGroupSports(sports: readonly GroupSport[]): GroupSport[] {
  return [...sports].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
}

// ── Errors ─────────────────────────────────────────────────────────────────────

/** Keys under `groups.errors` (messages/*.json). */
export type GroupErrorKey =
  | 'groupNotFound'
  | 'ownerMustTransfer'
  | 'ownerCannotLeave'
  | 'notManager'
  | 'notOwner'
  | 'notAllowed'
  | 'memberNotFound'
  | 'notPending'
  | 'notActive'
  | 'isOwner'
  | 'self'
  | 'userNotAvailable'
  | 'alreadyMember'
  | 'joinRequestPending'
  | 'invitationNotFound'
  | 'tooManySuggestions'
  | 'noProfile'
  | 'network'
  | 'generic';

const REASON_KEYS: Record<string, GroupErrorKey> = {
  group_not_found: 'groupNotFound',
  owner_must_transfer: 'ownerMustTransfer',
  owner_cannot_leave: 'ownerCannotLeave',
  not_group_manager: 'notManager',
  not_group_owner: 'notOwner',
  not_allowed: 'notAllowed',
  member_not_found: 'memberNotFound',
  not_pending: 'notPending',
  not_active: 'notActive',
  is_owner: 'isOwner',
  self: 'self',
  user_not_available: 'userNotAvailable',
  already_member: 'alreadyMember',
  join_request_pending: 'joinRequestPending',
  invitation_not_found: 'invitationNotFound',
  too_many_pending_suggestions: 'tooManySuggestions',
  no_profile: 'noProfile',
};

/** `details.reason` of a failed groups call ('owner_must_transfer', 'not_pending'…). */
export function groupErrorReason(result: ApiResult<unknown>): string | null {
  if (result.ok) return null;
  const details = result.details as { reason?: unknown } | undefined;
  return typeof details?.reason === 'string' ? details.reason : null;
}

export function groupErrorKey(result: ApiResult<unknown>): GroupErrorKey {
  if (result.ok) return 'generic';
  const reason = groupErrorReason(result);
  if (reason && REASON_KEYS[reason]) return REASON_KEYS[reason];
  if (result.status === 429) return 'tooManySuggestions';
  if (result.status === 404) return 'groupNotFound';
  if (result.error === 'network' || result.status === 0) return 'network';
  return 'generic';
}

/** Field errors the suggestion form can show, as `groups.suggest.fieldErrors.<key>`. */
const FIELD_ERROR_KEYS = new Set([
  'name.required',
  'name.too_short',
  'name.too_long',
  'description.too_long',
  'description.invalid',
  'sports.required',
  'sports.too_many',
  'sports.invalid',
  'sports.duplicate',
  'type.invalid',
  'municipalityId.required',
  'municipalityId.invalid',
]);

/** `groups.suggest.fieldErrors` key of a field error (`name_too_short`…), `generic` if unknown. */
export function groupFieldErrorKey(error: Pick<GroupFieldError, 'field' | 'code'>): string {
  const key = `${error.field}.${error.code}`;
  return FIELD_ERROR_KEYS.has(key) ? key.replace('.', '_') : 'generic';
}

/** A 400 `{ field, code }` from the API as a field error, or null. */
export function groupFieldErrorFromApi(details: unknown): GroupFieldError | null {
  const d = details as { field?: unknown; code?: unknown; index?: unknown } | undefined;
  if (typeof d?.field !== 'string' || typeof d.code !== 'string') return null;
  return {
    field: d.field as GroupFieldError['field'],
    code: d.code as GroupFieldError['code'],
    ...(typeof d.index === 'number' ? { index: d.index } : {}),
  };
}
