import type { LocalizedText, SupportedLocale } from './constants';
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
