import type { LocalizedText, SupportedLocale } from './constants';
import type { UserActivity } from './privacy';
import type { FriendRequestDirection, FriendRequestStatus, Relationship } from './social';
import type { SportAttributes } from './sport-attributes';
import type { DisciplineSlug, Level, PrimaryMetric, SportSlug } from './sports';

/**
 * Response envelope shared by every backend endpoint.
 * Success: { success: true, data, message? }   Error: { success: false, error, details? }
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  details?: unknown;
}

export interface PaginatedData<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Keyset (cursor) page. Pass `nextCursor` back as `?cursor=` to get the next page; null when
 * there are no more items. The cursor is opaque: never build or parse it on the client.
 */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

/** A Spanish municipality (INE), as the API returns it. */
export interface Municipality {
  id: string;
  name: string;
  provinceCode: string;
  provinceName: string;
  latitude: number;
  longitude: number;
}

export interface SportDiscipline {
  slug: DisciplineSlug;
  name: LocalizedText;
  displayOrder: number;
}

export interface Sport {
  slug: SportSlug;
  name: LocalizedText;
  color: string;
  icon: string;
  primaryMetric: PrimaryMetric;
  displayOrder: number;
  isActive: boolean;
  disciplines: SportDiscipline[];
}

/** One sport a user practises. */
export interface ProfileSport {
  sport: SportSlug;
  level: Level;
  disciplines: DisciplineSlug[];
  /** Pace in s/km for pace and speed sports (cycling shows it as km/h); null for duration ones. */
  paceSecPerKm: number | null;
  /** Answers to the sport's profile questions (see SPORT_ATTRIBUTES). */
  attributes: SportAttributes;
  isPrimary: boolean;
}

/** The signed-in user's own profile (camelCase, as the API returns it). */
export interface Profile {
  id: string;
  userId: string;
  email: string;
  name: string;
  bio: string | null;
  avatarPathBase: string | null;
  locale: SupportedLocale;
  municipality: Municipality | null;
  isAdmin: boolean;
  isActive: boolean;
  sports: ProfileSport[];
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A user as the admin panel lists them (GET /api/webadmin/users). */
export interface AdminUser {
  userId: string;
  email: string;
  name: string;
  municipality: Pick<Municipality, 'id' | 'name' | 'provinceName'> | null;
  sports: SportSlug[];
  isAdmin: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export const ADMIN_USER_STATUSES = ['all', 'active', 'blocked'] as const;
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];

// ── Social ──────────────────────────────────────────────────────────────────────

/** Another person as lists show them: public data only (never email, birth date or sex). */
export interface UserSummary {
  userId: string;
  name: string;
  avatarPathBase: string | null;
  municipality: Pick<Municipality, 'id' | 'name' | 'provinceName'> | null;
  primarySport: SportSlug | null;
}

/** A pending friend request; `user` is the other person (requester if received, addressee if sent). */
export interface FriendRequestItem {
  id: string;
  status: FriendRequestStatus;
  direction: FriendRequestDirection;
  createdAt: string;
  respondedAt: string | null;
  user: UserSummary;
}

export interface Friend extends UserSummary {
  friendsSince: string;
}

export interface BlockedUser extends UserSummary {
  blockedAt: string;
}

/** A result of the people search (never yourself and never anyone blocked either way). */
export interface UserSearchItem extends UserSummary {
  relationship: Exclude<Relationship, 'self' | 'blocked_by_me' | 'blocked_me'>;
}

/** Public profile of a person (GET /api/private/users/:userId/overview). */
export interface UserOverview extends UserSummary {
  /** null when relationship is blocked_by_me (minimal profile, so you can unblock) or restricted. */
  bio: string | null;
  /** Empty when relationship is blocked_by_me (kept when restricted). */
  sports: Pick<ProfileSport, 'sport' | 'level' | 'disciplines' | 'paceSecPerKm' | 'isPrimary'>[];
  /** null when relationship is blocked_by_me or restricted. */
  counts: { friends: number } | null;
  /**
   * true when their profileVisibility is `friends` and the viewer is not a friend: only name,
   * avatar, town and sports come back (no bio, counts or activity).
   */
  restricted: boolean;
  /**
   * Meetups they go to, when their activityVisibility lets the viewer see it; null otherwise
   * (and always null when restricted or blocked_by_me).
   */
  activity: UserActivity | null;
  memberSince: string;
  relationship: Relationship;
  /** The pending request when relationship is pending_incoming / pending_outgoing. */
  requestId: string | null;
}

// ── Stats (GET /api/private/users/:userId/stats) ────────────────────────────────

/** `?weeks=` of the stats endpoint: default and bounds (inclusive). */
export const USER_STATS_WEEKS = { default: 12, min: 4, max: 52 } as const;

/** Sums over a set of attended meetups. Distance in km (2 decimals), elevation in m, time in min. */
export interface UserStatsTotals {
  meetups: number;
  distanceKm: number;
  elevationM: number;
  durationMin: number;
}

/** One week of the chart: `weekStart` is its Monday (Europe/Madrid), `YYYY-MM-DD`. */
export interface UserStatsWeek extends UserStatsTotals {
  weekStart: string;
}

export interface UserStatsLifetime {
  /** Finished meetups attended (with `?sport=`, of that sport). */
  meetups: number;
  /** Active groups they are an active member of (with `?sport=`, groups of that sport). */
  groups: number;
  /** Friends with an active account (never sport-filtered). */
  friends: number;
  /** Published, not deleted routes they created (with `?sport=`, routes of that sport). */
  routesCreated: number;
}

export interface UserStatsSport {
  sport: SportSlug;
  /** Finished meetups of that sport attended, all time. */
  meetups: number;
}

/**
 * Activity stats of a person (GET /api/private/users/:userId/stats). "Attended" = a seat
 * (`signed_up`, not the waitlist) in a `finished` meetup, not marked `no_show`. When the
 * owner's activityVisibility does not let the viewer see it, `restricted: true` and every
 * block is null.
 */
export interface UserStats {
  restricted: boolean;
  /** The `?sport=` filter echoed back; null = all sports. */
  sport: SportSlug | null;
  /** Oldest first, always `?weeks=` entries (weeks without meetups are zeros). */
  weeks: UserStatsWeek[] | null;
  /** Sum of `weeks`. */
  totals: UserStatsTotals | null;
  /** The current week (the last entry of `weeks`). */
  thisWeek: UserStatsTotals | null;
  lifetime: UserStatsLifetime | null;
  /** All time, never sport-filtered; most meetups first. */
  sportsPracticed: UserStatsSport[] | null;
}
