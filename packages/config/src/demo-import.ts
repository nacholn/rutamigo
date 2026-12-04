/**
 * Bulk import of users, groups and routes from JSON files in the admin panel (seed data for
 * PRE). Same shape and report as the news import (articles.ts): `{ version: 1, items }`,
 * one row per item, idempotent by a natural key. See docs/features/FEATURE_DEMO_IMPORT.md.
 *
 * Order: users → groups → routes. Relations use natural keys (email, group slug), never ids.
 */

import type { GroupRole, RouteType, SupportedLocale } from './constants';
import type { GroupPayload } from './groups';
import type { RouteDifficulty, RouteTerrain } from './routes';
import type { SportSlug } from './sports';
import type { ProfileSport } from './types';

export const DEMO_IMPORT_KINDS = ['users', 'groups', 'routes'] as const;
export type DemoImportKind = (typeof DEMO_IMPORT_KINDS)[number];

export const DEMO_IMPORT_LIMITS = {
  maxItems: 100,
  /** Only these mailboxes can be created: public test inboxes, never a real person's address. */
  userEmailDomain: 'yopmail.com',
  /** Members listed in one group of the file. */
  maxMembers: 100,
  /** Groups one route of the file is added to. */
  maxRouteGroups: 10,
  /** Track points of one route ([lat, lng, ele?]). */
  minPoints: 2,
  maxPoints: 2000,
  /** Credit of a photo («Autor · Licencia · Wikimedia Commons»). */
  creditMax: 200,
} as const;

/** A photo downloaded by the server (Wikimedia Commons only) and its credit. */
export interface DemoImportPhoto {
  url: string;
  credit: string;
}

/** One person: a Supabase account (shared PRE password) plus a finished profile. */
export interface UserImportItem {
  email: string;
  name: string;
  bio?: string | null;
  municipalityId: string;
  locale?: SupportedLocale;
  sports: Array<Omit<ProfileSport, 'attributes' | 'paceSecPerKm' | 'isPrimary'> & {
    paceSecPerKm?: number | null;
    attributes?: ProfileSport['attributes'];
    isPrimary?: boolean;
  }>;
}

/** One group: the admin create payload plus fixed slug, owner, members and cover. */
export interface GroupImportItem extends GroupPayload {
  slug: string;
  ownerEmail: string;
  members?: Array<{ email: string; role?: Exclude<GroupRole, 'owner'> }>;
  cover?: DemoImportPhoto | null;
}

/** [latitude, longitude] or [latitude, longitude, elevation in metres]. */
export type DemoTrackPoint = [number, number] | [number, number, number];

/** One route: its track (the backend builds the GPX), creator, groups and photo. */
export interface RouteImportItem {
  title: string;
  description?: string | null;
  sports: SportSlug[];
  difficulty?: RouteDifficulty | null;
  terrain?: RouteTerrain[];
  routeType?: RouteType | null;
  municipalityId?: string;
  creatorEmail: string;
  groups?: string[];
  points: DemoTrackPoint[];
  photo?: DemoImportPhoto | null;
}

export interface DemoImportBundle<T> {
  version: 1;
  items: T[];
}

export type DemoImportStatus = 'created' | 'skipped' | 'failed' | 'valid';

export interface DemoImportItemResult {
  /** Position in the file (0-based). */
  index: number;
  /** Natural key: email, group slug or route title. */
  key: string;
  title: string;
  status: DemoImportStatus;
  id?: string;
  /**
   * `exists` (already there), `invalid` (+ field), `ref` (+ field: an email or group that does
   * not exist), `image` (created without photo), `error`.
   */
  reason?: 'exists' | 'invalid' | 'ref' | 'image' | 'error';
  field?: string;
}

export interface DemoImportResult {
  dryRun: boolean;
  items: DemoImportItemResult[];
}

/** Lower-case, trimmed email when it is a valid address of DEMO_IMPORT_LIMITS.userEmailDomain. */
export function normalizeDemoEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254) return null;
  const match = /^([a-z0-9._+-]+)@([a-z0-9.-]+)$/.exec(email);
  return match && match[2] === DEMO_IMPORT_LIMITS.userEmailDomain ? email : null;
}

/** Group slug written in the file: lower-case words joined by single dashes. */
export const isDemoGroupSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 140 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
