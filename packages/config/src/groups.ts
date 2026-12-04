import {
  GROUP_ROLES,
  GROUP_TYPES,
  JOIN_POLICIES,
  SEXES,
  VISIBILITIES,
  type GroupRole,
  type GroupType,
  type JoinPolicy,
  type Sex,
  type Visibility,
} from './constants';
import { isMunicipalityId, normalizeSearch } from './municipalities';
import {
  LEVELS,
  SPORT_SLUGS,
  isLevel,
  isSportSlug,
  parseDisciplines,
  type DisciplineSlug,
  type Level,
  type SportSlug,
} from './sports';
import type { Municipality, UserSummary } from './types';

/**
 * Groups (Block 3). Groups are created ONLY by platform admins (webadmin); people send
 * suggestions. Shared by backend (validation) and web / webadmin (forms, buttons).
 * Error codes are stable strings the apps translate, never human text.
 */

// ── Limits ──────────────────────────────────────────────────────────────────────

export const GROUP_NAME_MIN_LENGTH = 3;
export const GROUP_NAME_MAX_LENGTH = 120;
export const GROUP_DESCRIPTION_MAX_LENGTH = 2000;
export const GROUP_URL_MAX_LENGTH = 500;
/** groups.slug is varchar(140): room for a `-NNN` suffix. */
export const GROUP_SLUG_BASE_MAX_LENGTH = 120;
export const GROUP_META_DESCRIPTION_MAX_LENGTH = 300;
export const GROUP_ADMIN_NOTE_MAX_LENGTH = 1000;
export const GROUP_MAX_MEETUP_PARTICIPANTS_MIN = 1;
export const GROUP_MAX_MEETUP_PARTICIPANTS_MAX = 1000;
export const GROUP_DEFAULT_MAX_MEETUP_PARTICIPANTS = 49;
/** A person can have at most this many suggestions waiting for review. */
export const MAX_PENDING_GROUP_SUGGESTIONS = 3;
/** Members shown in the group overview. */
export const GROUP_OVERVIEW_MEMBERS = 12;
/** "Near" filter radius (km): default and maximum. */
export const GROUP_NEAR_DEFAULT_RADIUS_KM = 25;
export const GROUP_NEAR_MAX_RADIUS_KM = 200;

/**
 * `sort` of GET /api/{public,private}/groups: `name` (default, A→Z) or `members` (most members
 * first, then name). A `nextCursor` only works with the sort it came from (else 400 cursor).
 */
export type GroupSort = 'name' | 'members';

// ── Enumerations ───────────────────────────────────────────────────────────────

export const GROUP_MEMBER_STATUSES = ['active', 'pending'] as const;
export type GroupMemberStatus = (typeof GROUP_MEMBER_STATUSES)[number];

/** What an owner / admin can do to a member (PATCH /groups/:id/members/:userId). */
export const GROUP_MEMBER_ACTIONS = [
  'approve',
  'reject',
  'promote',
  'demote',
  'transfer_ownership',
] as const;
export type GroupMemberAction = (typeof GROUP_MEMBER_ACTIONS)[number];

/** `remove` is DELETE /groups/:id/members/:userId; listed here for the permission matrix. */
export type GroupMemberPermission = GroupMemberAction | 'remove';

/** Whether the web shows a confirmation dialog before joining. */
export const SHOW_JOIN_CONFIRMATION = ['always', 'ask', 'none'] as const;
export type ShowJoinConfirmation = (typeof SHOW_JOIN_CONFIRMATION)[number];

export const GROUP_SUGGESTION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type GroupSuggestionStatus = (typeof GROUP_SUGGESTION_STATUSES)[number];

export const GROUP_SUGGESTION_ACTIONS = ['approve', 'reject'] as const;
export type GroupSuggestionAction = (typeof GROUP_SUGGESTION_ACTIONS)[number];

export const GROUP_INVITATION_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'] as const;
export type GroupInvitationStatus = (typeof GROUP_INVITATION_STATUSES)[number];

export const GROUP_INVITATION_ACTIONS = ['accept', 'decline'] as const;
export type GroupInvitationAction = (typeof GROUP_INVITATION_ACTIONS)[number];

/** Admin list filter for groups. */
export const ADMIN_GROUP_STATUSES = ['all', 'active', 'inactive'] as const;
export type AdminGroupStatus = (typeof ADMIN_GROUP_STATUSES)[number];

export const isGroupType = (v: unknown): v is GroupType =>
  typeof v === 'string' && (GROUP_TYPES as readonly string[]).includes(v);
export const isGroupRole = (v: unknown): v is GroupRole =>
  typeof v === 'string' && (GROUP_ROLES as readonly string[]).includes(v);
export const isGroupMemberAction = (v: unknown): v is GroupMemberAction =>
  typeof v === 'string' && (GROUP_MEMBER_ACTIONS as readonly string[]).includes(v);
export const isGroupInvitationAction = (v: unknown): v is GroupInvitationAction =>
  typeof v === 'string' && (GROUP_INVITATION_ACTIONS as readonly string[]).includes(v);
export const isGroupSuggestionStatus = (v: unknown): v is GroupSuggestionStatus =>
  typeof v === 'string' && (GROUP_SUGGESTION_STATUSES as readonly string[]).includes(v);
export const isGroupSuggestionAction = (v: unknown): v is GroupSuggestionAction =>
  typeof v === 'string' && (GROUP_SUGGESTION_ACTIONS as readonly string[]).includes(v);
export const isShowJoinConfirmation =(v: unknown): v is ShowJoinConfirmation =>
  typeof v === 'string' && (SHOW_JOIN_CONFIRMATION as readonly string[]).includes(v);

// ── Permission matrix ──────────────────────────────────────────────────────────

export interface GroupMemberRef {
  role: GroupRole;
  status: GroupMemberStatus;
}

/**
 * Whether `actor` (an ACTIVE member with that role, or null for a non-member) may apply
 * `action` to `target`. Self-actions are never allowed here (leaving is its own endpoint).
 *
 * | action               | owner                         | admin                      | member |
 * |----------------------|-------------------------------|----------------------------|--------|
 * | approve / reject     | pending requests              | pending requests           | no     |
 * | remove               | any admin or member           | members only (not admins)  | no     |
 * | promote              | active member → admin         | no                         | no     |
 * | demote               | admin → member                | no                         | no     |
 * | transfer_ownership   | to an active admin or member  | no                         | no     |
 */
export function canManageMember(
  actorRole: GroupRole | null,
  target: GroupMemberRef,
  action: GroupMemberPermission
): boolean {
  if (actorRole !== 'owner' && actorRole !== 'admin') return false;
  switch (action) {
    case 'approve':
    case 'reject':
      return target.status === 'pending';
    case 'remove':
      if (target.role === 'owner') return false;
      if (target.status === 'pending') return true;
      return actorRole === 'owner' || target.role === 'member';
    case 'promote':
      return actorRole === 'owner' && target.status === 'active' && target.role === 'member';
    case 'demote':
      return actorRole === 'owner' && target.status === 'active' && target.role === 'admin';
    case 'transfer_ownership':
      return actorRole === 'owner' && target.status === 'active' && target.role !== 'owner';
  }
}

/** Owner or admin of the group (they see pending requests and invite people). */
export const isGroupManager = (role: GroupRole | null | undefined): boolean =>
  role === 'owner' || role === 'admin';

// ── API shapes ─────────────────────────────────────────────────────────────────

export interface GroupSport {
  sport: SportSlug;
  /** Empty = every level. */
  levels: Level[];
  disciplines: DisciplineSlug[];
  isPrimary: boolean;
}

/** The viewer's own membership; null when they are not a member and have not asked to join. */
export interface GroupMembership {
  status: GroupMemberStatus;
  role: GroupRole;
}

export type GroupMunicipality = Pick<Municipality, 'id' | 'name' | 'provinceName'>;

/** A group in lists (search, "my groups"). */
export interface GroupSummary {
  id: string;
  slug: string;
  name: string;
  type: GroupType;
  visibility: Visibility;
  joinPolicy: JoinPolicy;
  municipality: GroupMunicipality | null;
  sports: GroupSport[];
  memberCount: number;
  mainImagePathBase: string | null;
  /** Always null in /api/public. */
  membership: GroupMembership | null;
  /** Only with the `near` filter: km from the reference town to the group's town. */
  distanceKm: number | null;
}

/** Everything about one group (no member list). */
export interface GroupDetail extends GroupSummary {
  description: string | null;
  websiteUrl: string | null;
  instagramUrl: string | null;
  maxMeetupParticipants: number;
  attendanceEnabled: boolean;
  /** null = open to everyone. */
  sexes: Sex[] | null;
  showJoinConfirmation: ShowJoinConfirmation;
  /**
   * Gallery photos (path bases, display order, at most IMAGE_LIMITS.groupGalleryMax); the main
   * image is `mainImagePathBase`. Optional so older clients and fixtures stay valid.
   */
  images?: string[];
  /** «Autor · Licencia · Wikimedia Commons» of an imported cover; null for an uploaded one. */
  mainImageCredit?: string | null;
  createdAt: string;
}

/** A member as lists show them (always block-filtered for the viewer). */
export interface GroupMember extends UserSummary {
  role: GroupRole;
  status: GroupMemberStatus;
  /** When they became active (or asked, while pending). */
  joinedAt: string;
  /** When they asked to join (approval groups); null when they joined directly or by invitation. */
  requestedAt: string | null;
}

/** GET /api/private/groups/:id/overview */
export interface GroupOverview extends GroupDetail {
  /** First GROUP_OVERVIEW_MEMBERS active members: owner, admins, then by name. */
  members: GroupMember[];
  counts: {
    members: number;
    admins: number;
    /** Only for owner / admins; null for everyone else. */
    pendingRequests: number | null;
  };
  /** A pending invitation for the viewer (accept / decline it from here). */
  pendingInvitationId: string | null;
  /**
   * The group chat (open `/private/chat/{conversationId}`) when the viewer is an active member
   * of the group and of its conversation; null otherwise. Optional for older fixtures.
   */
  conversationId?: string | null;
}

/** GET /api/public/groups/:slug — no members, only counts. */
export interface PublicGroupDetail extends GroupDetail {
  counts: { members: number };
}

export interface GroupSuggestion {
  id: string;
  name: string;
  description: string | null;
  sports: SportSlug[];
  type: GroupType;
  municipality: GroupMunicipality | null;
  status: GroupSuggestionStatus;
  adminNote: string | null;
  /** Slug and id of the group created when it was approved. */
  createdGroup: { id: string; slug: string } | null;
  reviewedAt: string | null;
  createdAt: string;
}

/** A suggestion in the admin panel (with who sent it). */
export interface AdminGroupSuggestion extends GroupSuggestion {
  user: { userId: string; name: string; email: string } | null;
  reviewedBy: string | null;
}

export interface GroupInvitation {
  id: string;
  status: GroupInvitationStatus;
  createdAt: string;
  respondedAt: string | null;
  group: Pick<GroupSummary, 'id' | 'slug' | 'name' | 'type' | 'mainImagePathBase' | 'memberCount'>;
  /** Who invited (received list) — null when that account is gone. */
  inviter: UserSummary | null;
  /** Who was invited (group's pending list). */
  invitee: UserSummary | null;
}

/** A group in the admin panel. */
export interface AdminGroup extends GroupDetail {
  isActive: boolean;
  metaDescription: string | null;
  owner: { userId: string; name: string; email: string } | null;
  createdBy: string | null;
  updatedAt: string;
}

/** A member in the admin panel (no block filter: moderation sees everyone). */
export interface AdminGroupMember {
  userId: string;
  name: string;
  email: string;
  role: GroupRole;
  status: GroupMemberStatus;
  isActive: boolean;
  joinedAt: string;
  requestedAt: string | null;
}

// ── Input parsing ──────────────────────────────────────────────────────────────

export type GroupField =
  | 'name'
  | 'description'
  | 'type'
  | 'municipalityId'
  | 'sports'
  | 'visibility'
  | 'joinPolicy'
  | 'maxMeetupParticipants'
  | 'attendanceEnabled'
  | 'sexes'
  | 'websiteUrl'
  | 'instagramUrl'
  | 'metaDescription'
  | 'showJoinConfirmation'
  | 'isActive'
  | 'note';

export type GroupErrorCode =
  | 'required'
  | 'invalid'
  | 'too_short'
  | 'too_long'
  | 'too_many'
  | 'duplicate'
  | 'primary';

export interface GroupFieldError {
  field: GroupField;
  code: GroupErrorCode;
  index?: number;
}

export type GroupParseResult<T> = { ok: true; value: T } | ({ ok: false } & GroupFieldError);

const invalid = (field: GroupField, code: GroupErrorCode, index?: number) =>
  ({ ok: false, field, code, ...(index === undefined ? {} : { index }) }) as const;

/** Trimmed, inner whitespace collapsed, 3–120 characters. */
export function parseGroupName(value: unknown): GroupParseResult<string> {
  if (typeof value !== 'string') return invalid('name', 'required');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) return invalid('name', 'required');
  if (name.length < GROUP_NAME_MIN_LENGTH) return invalid('name', 'too_short');
  if (name.length > GROUP_NAME_MAX_LENGTH) return invalid('name', 'too_long');
  return { ok: true, value: name };
}

/** Optional text: missing / null / blank → null, otherwise trimmed and at most `max`. */
function parseOptionalText(
  field: GroupField,
  value: unknown,
  max: number
): GroupParseResult<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string') return invalid(field, 'invalid');
  const text = value.trim();
  if (text.length > max) return invalid(field, 'too_long');
  return { ok: true, value: text || null };
}

export const parseGroupDescription = (value: unknown) =>
  parseOptionalText('description', value, GROUP_DESCRIPTION_MAX_LENGTH);

/** Optional http(s) URL. */
function parseUrl(field: GroupField, value: unknown): GroupParseResult<string | null> {
  const text = parseOptionalText(field, value, GROUP_URL_MAX_LENGTH);
  if (!text.ok || text.value === null) return text;
  try {
    const url = new URL(text.value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return invalid(field, 'invalid');
  } catch {
    return invalid(field, 'invalid');
  }
  return text;
}

/** Sport slugs of a suggestion: 1..all, from the catalogue, no repeats. */
export function parseSuggestionSports(value: unknown): GroupParseResult<SportSlug[]> {
  if (!Array.isArray(value) || value.length === 0) return invalid('sports', 'required');
  if (value.length > SPORT_SLUGS.length) return invalid('sports', 'too_many');
  const seen = new Set<SportSlug>();
  for (const [index, sport] of value.entries()) {
    if (!isSportSlug(sport)) return invalid('sports', 'invalid', index);
    if (seen.has(sport)) return invalid('sports', 'duplicate', index);
    seen.add(sport);
  }
  return { ok: true, value: [...seen] };
}

/**
 * The sports of a group: 1..all, from the catalogue, no repeats; levels from LEVELS (empty =
 * all), disciplines of that sport. Exactly one primary: none marked → the first; two → error.
 * Plain slugs (`['trail']`) are accepted as `{ sport: 'trail' }`.
 */
export function parseGroupSports(value: unknown): GroupParseResult<GroupSport[]> {
  if (!Array.isArray(value) || value.length === 0) return invalid('sports', 'required');
  if (value.length > SPORT_SLUGS.length) return invalid('sports', 'too_many');
  const seen = new Set<SportSlug>();
  const sports: GroupSport[] = [];
  for (const [index, raw] of value.entries()) {
    const item: Record<string, unknown> =
      typeof raw === 'string' ? { sport: raw } : raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    if (!isSportSlug(item.sport)) return invalid('sports', 'invalid', index);
    const sport = item.sport;
    if (seen.has(sport)) return invalid('sports', 'duplicate', index);
    seen.add(sport);

    const rawLevels = item.levels ?? [];
    if (!Array.isArray(rawLevels) || !rawLevels.every(isLevel)) return invalid('sports', 'invalid', index);
    const levels = LEVELS.filter((l) => (rawLevels as Level[]).includes(l));

    const disciplines = parseDisciplines(sport, item.disciplines ?? []);
    if (!disciplines) return invalid('sports', 'invalid', index);

    sports.push({ sport, levels, disciplines, isPrimary: item.isPrimary === true });
  }
  const primaries = sports.filter((s) => s.isPrimary).length;
  if (primaries > 1) return invalid('sports', 'primary');
  if (primaries === 0) sports[0].isPrimary = true;
  return { ok: true, value: sports };
}

/** Body of POST /api/private/group-suggestions. */
export interface GroupSuggestionPayload {
  name: string;
  description: string | null;
  sports: SportSlug[];
  type: GroupType;
  /** Required for `local`, optional otherwise. */
  municipalityId: string | null;
}

export function parseGroupSuggestionPayload(
  body: Record<string, unknown>
): GroupParseResult<GroupSuggestionPayload> {
  const name = parseGroupName(body.name);
  if (!name.ok) return name;
  const description = parseGroupDescription(body.description);
  if (!description.ok) return description;
  const sports = parseSuggestionSports(body.sports);
  if (!sports.ok) return sports;
  const type = body.type ?? 'general';
  if (!isGroupType(type)) return invalid('type', 'invalid');
  const location = parseLocation(type, body.municipalityId);
  if (!location.ok) return location;
  return {
    ok: true,
    value: {
      name: name.value,
      description: description.value,
      sports: sports.value,
      type,
      municipalityId: location.value,
    },
  };
}

function parseLocation(type: GroupType, value: unknown): GroupParseResult<string | null> {
  const empty = value === undefined || value === null || value === '';
  if (type === 'local' && empty) return invalid('municipalityId', 'required');
  if (empty) return { ok: true, value: null };
  if (!isMunicipalityId(value)) return invalid('municipalityId', 'invalid');
  return { ok: true, value };
}

/** Group fields an admin sets (webadmin create / edit). */
export interface GroupPayload {
  name?: string;
  description?: string | null;
  type?: GroupType;
  municipalityId?: string | null;
  sports?: GroupSport[];
  visibility?: Visibility;
  joinPolicy?: JoinPolicy;
  maxMeetupParticipants?: number;
  attendanceEnabled?: boolean;
  sexes?: Sex[] | null;
  websiteUrl?: string | null;
  instagramUrl?: string | null;
  metaDescription?: string | null;
  showJoinConfirmation?: ShowJoinConfirmation;
}

/**
 * Validates admin group input. `create` requires name and sports (type defaults to general);
 * `update` only checks what is present; pass the stored type as `currentType` so clearing the
 * town of a local group fails here. (Changing the type to local without sending a town is
 * checked by the backend against the stored town.)
 */
export function parseGroupPayload(
  body: Record<string, unknown>,
  mode: 'create' | 'update',
  currentType?: GroupType
): GroupParseResult<GroupPayload> {
  const value: GroupPayload = {};
  const creating = mode === 'create';
  const has = (key: string) => body[key] !== undefined;

  if (creating || has('name')) {
    const name = parseGroupName(body.name);
    if (!name.ok) return name;
    value.name = name.value;
  }
  if (has('description')) {
    const description = parseGroupDescription(body.description);
    if (!description.ok) return description;
    value.description = description.value;
  }
  if (creating || has('type')) {
    const type = body.type ?? 'general';
    if (!isGroupType(type)) return invalid('type', 'invalid');
    value.type = type;
  }
  if (creating || has('municipalityId')) {
    const location = parseLocation(value.type ?? currentType ?? 'general', body.municipalityId);
    if (!location.ok) return location;
    value.municipalityId = location.value;
  }
  if (creating || has('sports')) {
    const sports = parseGroupSports(body.sports);
    if (!sports.ok) return sports;
    value.sports = sports.value;
  }
  if (has('visibility')) {
    if (!(VISIBILITIES as readonly unknown[]).includes(body.visibility)) return invalid('visibility', 'invalid');
    value.visibility = body.visibility as Visibility;
  }
  if (has('joinPolicy')) {
    if (!(JOIN_POLICIES as readonly unknown[]).includes(body.joinPolicy)) return invalid('joinPolicy', 'invalid');
    value.joinPolicy = body.joinPolicy as JoinPolicy;
  }
  if (has('maxMeetupParticipants')) {
    const n = body.maxMeetupParticipants;
    if (
      typeof n !== 'number' ||
      !Number.isInteger(n) ||
      n < GROUP_MAX_MEETUP_PARTICIPANTS_MIN ||
      n > GROUP_MAX_MEETUP_PARTICIPANTS_MAX
    ) {
      return invalid('maxMeetupParticipants', 'invalid');
    }
    value.maxMeetupParticipants = n;
  }
  if (has('attendanceEnabled')) {
    if (typeof body.attendanceEnabled !== 'boolean') return invalid('attendanceEnabled', 'invalid');
    value.attendanceEnabled = body.attendanceEnabled;
  }
  if (has('sexes')) {
    if (body.sexes === null) {
      value.sexes = null;
    } else {
      const raw = body.sexes;
      if (!Array.isArray(raw) || raw.length === 0 || !raw.every((s) => (SEXES as readonly unknown[]).includes(s))) {
        return invalid('sexes', 'invalid');
      }
      value.sexes = SEXES.filter((s) => (raw as Sex[]).includes(s));
    }
  }
  for (const key of ['websiteUrl', 'instagramUrl'] as const) {
    if (has(key)) {
      const url = parseUrl(key, body[key]);
      if (!url.ok) return url;
      value[key] = url.value;
    }
  }
  if (has('metaDescription')) {
    const meta = parseOptionalText('metaDescription', body.metaDescription, GROUP_META_DESCRIPTION_MAX_LENGTH);
    if (!meta.ok) return meta;
    value.metaDescription = meta.value;
  }
  if (has('showJoinConfirmation')) {
    if (!isShowJoinConfirmation(body.showJoinConfirmation)) return invalid('showJoinConfirmation', 'invalid');
    value.showJoinConfirmation = body.showJoinConfirmation;
  }
  return { ok: true, value };
}

/** Optional admin note when rejecting a suggestion. */
export const parseAdminNote = (value: unknown) =>
  parseOptionalText('note', value, GROUP_ADMIN_NOTE_MAX_LENGTH);

/**
 * URL slug from a group name: accent-stripped, lowercase, words joined by `-` (ñ → n, ç → c).
 * Never empty ("group" as a fallback). The backend adds `-2`, `-3`… on conflict.
 */
export function slugifyGroupName(name: string): string {
  const base = normalizeSearch(name)
    .replace(/ñ/g, 'n')
    .replace(/ç/g, 'c')
    .replace(/ /g, '-')
    .slice(0, GROUP_SLUG_BASE_MAX_LENGTH)
    .replace(/-+$/g, '');
  return base || 'group';
}
