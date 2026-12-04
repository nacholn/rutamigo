/**
 * Routes (block 12): reusable routes with an optional GPX track, shared by the backend, the web
 * and the admin panel. See docs/features/FEATURE_ROUTES.md.
 *
 * - A route has one or more sports (route_sports), each with its own estimated time.
 * - With a GPX the stats (distance, elevation, altitudes, start / end, bbox, polyline) are
 *   computed by the backend and cannot be typed by hand; without one they are typed (manual route).
 * - Estimated minutes per sport: automatic from `estimateMinutes` unless the owner types one.
 */

import { ROUTE_TYPES, type RouteType } from './constants';
import { MEETUP_MAX_ESTIMATED_MINUTES } from './meetups';
import { isMunicipalityId, normalizeSearch } from './municipalities';
import { LEVELS, isLevel, isSportSlug, type Level, type SportSlug } from './sports';
import type { Municipality, UserSummary } from './types';

/** Same three levels as everything else. */
export const ROUTE_DIFFICULTIES = LEVELS;
export type RouteDifficulty = Level;

/** Must match the CHECK `routes_terrain_valid` (migration 1800100000000). */
export const ROUTE_TERRAINS = ['asphalt', 'dirt_track', 'trail', 'technical', 'rock', 'snow', 'sand', 'mixed'] as const;
export type RouteTerrain = (typeof ROUTE_TERRAINS)[number];

export const isRouteTerrain = (v: unknown): v is RouteTerrain =>
  typeof v === 'string' && (ROUTE_TERRAINS as readonly string[]).includes(v);
export const isRouteType = (v: unknown): v is RouteType =>
  typeof v === 'string' && (ROUTE_TYPES as readonly string[]).includes(v);

export const ROUTE_LIMITS = {
  titleMin: 3,
  titleMax: 160,
  descriptionMax: 5000,
  urlMax: 500,
  sportsMax: 4,
  /** Manual distance / elevation bounds (a GPX is checked against the same ones). */
  maxDistanceKm: 1000,
  maxElevationM: 20000,
  minAltitudeM: -500,
  maxAltitudeM: 9000,
  /** Track / route points read from one GPX (more → 400 gpx_too_many_points). */
  gpxMaxPoints: 50_000,
  /** The simplified polyline stored for maps (Douglas–Peucker, then even sampling). */
  polylineMaxPoints: 300,
  /** Elevation changes below this (m) are GPS noise and do not add to gain / loss. */
  elevationThresholdM: 3,
  /** Start and end closer than this (m) → the route is circular. */
  loopThresholdM: 200,
  /** The nearest town must be within this radius of the GPX start (km); else municipalityId is required. */
  municipalityMaxKm: 30,
  /** Photos of one route (the generated map preview is not counted). */
  photosMax: 12,
  /** Routes one group can list. */
  groupRoutesMax: 100,
  /** Original GPX file name kept for the download (sanitised). */
  originalNameMax: 120,
} as const;

// ── Duration estimate ─────────────────────────────────────────────────────────

/**
 * Default rule per sport: `secPerKm` on the flat plus `secPer100mGain` for every 100 m of
 * climbing. Built from each sport's usual metric (SPORT_PRIMARY_METRIC):
 * - running (pace): 6:00 min/km + 1 min per 100 m;
 * - trail (pace): 7:30 min/km + 6 min per 100 m;
 * - trekking (duration): Naismith — 5 km/h (12 min/km) + 1 h per 600 m (10 min per 100 m);
 * - cycling (speed): 20 km/h (3 min/km) + 5 min per 100 m.
 */
export const ROUTE_ESTIMATE_RULES: Record<SportSlug, { secPerKm: number; secPer100mGain: number }> = {
  running: { secPerKm: 360, secPer100mGain: 60 },
  trail: { secPerKm: 450, secPer100mGain: 360 },
  trekking: { secPerKm: 720, secPer100mGain: 600 },
  cycling: { secPerKm: 180, secPer100mGain: 300 },
};

/** Minutes for `sport` over the distance and gain; null without a positive distance. */
export function estimateMinutes(sport: SportSlug, distanceKm: number | null, gainM: number | null): number | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) return null;
  const rule = ROUTE_ESTIMATE_RULES[sport];
  const gain = typeof gainM === 'number' && Number.isFinite(gainM) && gainM > 0 ? gainM : 0;
  const seconds = distanceKm * rule.secPerKm + (gain / 100) * rule.secPer100mGain;
  return Math.min(MEETUP_MAX_ESTIMATED_MINUTES, Math.max(1, Math.round(seconds / 60)));
}

// ── Map preview palette ───────────────────────────────────────────────────────

/**
 * Colours of the server-rendered route preview (a PNG cannot read CSS variables). Same values
 * as packages/ui/src/theme.css: background Paper, grid Border, track Coral over an Ink halo,
 * start Trail-green, finish Berry, marker outline Paper. Change them only together with the theme.
 */
export const ROUTE_MAP_PALETTE = {
  background: '#fff9f4', // --brand-paper
  grid: '#efe3da', // --border
  halo: '#1b1035', // --brand-ink
  track: '#ff5a4e', // --brand-coral
  start: '#19c37d', // --sport-trail
  finish: '#ff3d8b', // --brand-berry
  markerStroke: '#fff9f4', // --brand-paper
} as const;

export const ROUTE_MAP_SIZE = { width: 1200, height: 630, padding: 60 } as const;

// ── API shapes ────────────────────────────────────────────────────────────────

/** [latitude, longitude] pairs, 5 decimals, start first. */
export type RoutePolyline = [number, number][];

export interface RouteBoundingBox {
  minLatitude: number;
  minLongitude: number;
  maxLatitude: number;
  maxLongitude: number;
}

export interface RouteSport {
  sport: SportSlug;
  estimatedMinutes: number | null;
  /** True when the owner typed the time; false = computed with estimateMinutes. */
  estimateIsManual: boolean;
}

/** Stats computed from a GPX (or typed for a manual route). */
export interface RouteStats {
  distanceKm: number | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  maxAltitudeM: number | null;
  minAltitudeM: number | null;
}

export type RouteMunicipality = Pick<Municipality, 'id' | 'name' | 'provinceName'>;

/** A route in lists (GET /api/{private,public}/routes, group routes). */
export interface RouteSummary extends RouteStats {
  id: string;
  slug: string;
  title: string;
  municipality: RouteMunicipality;
  routeType: RouteType | null;
  difficulty: RouteDifficulty | null;
  terrain: RouteTerrain[];
  sports: RouteSport[];
  /** First photo, or the generated map preview. */
  mainImagePathBase: string | null;
  hasGpx: boolean;
  isPublished: boolean;
  createdAt: string;
  /** Only with the `near` filter: km from the reference town to the route's start town. */
  distanceFromKm: number | null;
}

export interface RouteImage {
  id: string;
  pathBase: string;
  createdAt: string;
  /** Uploader, route owner or manager of a group that lists the route. */
  canDelete: boolean;
}

export interface RoutePermissions {
  /** Owner, or active owner / admin of a group that lists the route. */
  canEdit: boolean;
  /** Owner only. */
  canDelete: boolean;
  canUploadImages: boolean;
}

interface RouteDetailBase extends RouteSummary {
  description: string | null;
  url: string | null;
  startLatitude: number | null;
  startLongitude: number | null;
  endLatitude: number | null;
  endLongitude: number | null;
  bbox: RouteBoundingBox | null;
  /** Simplified track for maps (≤ ROUTE_LIMITS.polylineMaxPoints); null for a manual route. */
  polyline: RoutePolyline | null;
  pointsCount: number | null;
  /** The generated preview (also the main image while there is no photo). */
  mapImagePathBase: string | null;
  /** `/uploads/files/routes/…gpx` (served as a download), null without GPX. */
  gpxUrl: string | null;
  gpxOriginalName: string | null;
  /** «Autor · Licencia · Wikimedia Commons» of an imported main photo; null otherwise. */
  mainImageCredit?: string | null;
  updatedAt: string;
}

/** GET /api/private/routes/:idOrSlug */
export interface RouteDetail extends RouteDetailBase {
  createdBy: UserSummary | null;
  images: RouteImage[];
  /** Active groups that list this route and the viewer can see. */
  groups: { id: string; slug: string; name: string }[];
  /** Meetups that use the route (any status). */
  meetupsCount: number;
  permissions: RoutePermissions;
}

/** GET /api/public/routes/:slug — published routes only; the creator is reduced to a name. */
export interface PublicRouteDetail extends RouteDetailBase {
  creatorName: string | null;
  images: string[];
}

/** GET /api/private/groups/:id/routes */
export interface GroupRouteList {
  items: (RouteSummary & { addedAt: string })[];
  /** The viewer is an active owner / admin of the group (attach / detach). */
  canManage: boolean;
  max: number;
}

/** GET /api/webadmin/routes */
export interface AdminRoute extends RouteSummary {
  createdBy: { userId: string; name: string } | null;
  deletedAt: string | null;
  meetupsCount: number;
  groupsCount: number;
  updatedAt: string;
}

/** GET /api/webadmin/routes/:id */
export interface AdminRouteDetail extends AdminRoute {
  description: string | null;
  url: string | null;
  polyline: RoutePolyline | null;
  /** Points in the original GPX (the polyline is simplified to ≤ 300). */
  pointsCount: number | null;
  mapImagePathBase: string | null;
  gpxUrl: string | null;
  gpxOriginalName: string | null;
  images: string[];
}

export const ADMIN_ROUTE_STATUSES = ['all', 'published', 'unpublished', 'deleted'] as const;
export type AdminRouteStatus = (typeof ADMIN_ROUTE_STATUSES)[number];

/** DELETE /api/private/routes/:id — `soft` when meetups / series still use the route. */
export interface RouteDeleted {
  id: string;
  mode: 'soft' | 'hard';
}

/** POST|DELETE /api/private/groups/:id/routes/:routeId */
export interface GroupRouteChange {
  groupId: string;
  routeId: string;
  attached: boolean;
}

/** GET|POST /api/private/routes/:id/images */
export interface RouteImageList {
  items: RouteImage[];
  max: number;
  canUpload: boolean;
  remaining: number;
}

/** POST /api/private/routes/:id/images → 201 */
export interface RouteImagesAdded {
  items: RouteImage[];
  mainImagePathBase: string | null;
}

/** DELETE /api/private/routes/:id/images/:imageId */
export interface RouteImageDeleted {
  id: string;
  deleted: true;
  mainImagePathBase: string | null;
}

// ── Payload ───────────────────────────────────────────────────────────────────

export type RouteField =
  | 'title'
  | 'description'
  | 'sports'
  | 'difficulty'
  | 'terrain'
  | 'routeType'
  | 'url'
  | 'municipalityId'
  | 'startLatitude'
  | 'startLongitude'
  | 'distanceKm'
  | 'elevationGainM'
  | 'elevationLossM'
  | 'maxAltitudeM'
  | 'estimatedMinutes'
  | 'isPublished'
  | 'gpx';

export type RouteErrorCode =
  | 'required'
  | 'invalid'
  | 'too_short'
  | 'too_long'
  | 'too_many'
  | 'duplicate'
  /** A stat typed for a route whose stats come from its GPX. */
  | 'not_applicable'
  /** Backend only: town / sport that does not exist (or is inactive). */
  | 'not_found';

export interface RouteFieldError {
  field: RouteField;
  code: RouteErrorCode;
  index?: number;
}

export type RouteParseResult<T> = { ok: true; value: T } | ({ ok: false } & RouteFieldError);

/** Validated fields; on update only what was sent is present. */
export interface RoutePayload {
  title?: string;
  description?: string | null;
  sports?: SportSlug[];
  difficulty?: RouteDifficulty | null;
  terrain?: RouteTerrain[];
  routeType?: RouteType | null;
  url?: string | null;
  municipalityId?: string;
  startLatitude?: number | null;
  startLongitude?: number | null;
  distanceKm?: number | null;
  elevationGainM?: number | null;
  elevationLossM?: number | null;
  maxAltitudeM?: number | null;
  /** Typed minutes per sport; null for a sport = back to the automatic estimate. */
  estimatedMinutes?: Partial<Record<SportSlug, number | null>>;
}

/** Keys parseRoutePayload reads (the backend refuses any other key with 400 { field }). */
export const ROUTE_PAYLOAD_KEYS = [
  'title',
  'description',
  'sports',
  'difficulty',
  'terrain',
  'routeType',
  'url',
  'municipalityId',
  'startLatitude',
  'startLongitude',
  'distanceKm',
  'elevationGainM',
  'elevationLossM',
  'maxAltitudeM',
  'estimatedMinutes',
] as const satisfies readonly RouteField[];

/** Stats that come from the GPX when there is one. */
export const ROUTE_GPX_STAT_KEYS = [
  'startLatitude',
  'startLongitude',
  'distanceKm',
  'elevationGainM',
  'elevationLossM',
  'maxAltitudeM',
] as const satisfies readonly RouteField[];

const bad = (field: RouteField, code: RouteErrorCode, index?: number) =>
  ({ ok: false, field, code, ...(index === undefined ? {} : { index }) }) as const;

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';

function toNumber(value: unknown): number | null | undefined {
  if (isEmpty(value)) return null;
  const n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

/** A JSON-encoded value (multipart fields are strings); other values pass through. */
function maybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  if (!t.startsWith('[') && !t.startsWith('{')) return value;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

function optionalText(field: RouteField, value: unknown, max: number): RouteParseResult<string | null> {
  if (isEmpty(value)) return { ok: true, value: null };
  if (typeof value !== 'string') return bad(field, 'invalid');
  const text = value.trim();
  if (text.length > max) return bad(field, 'too_long');
  return { ok: true, value: text || null };
}

function optionalInt(field: RouteField, value: unknown, min: number, max: number): RouteParseResult<number | null> {
  const n = toNumber(value);
  if (n === null) return { ok: true, value: null };
  if (n === undefined || !Number.isInteger(n) || n < min) return bad(field, 'invalid');
  if (n > max) return bad(field, 'too_many');
  return { ok: true, value: n };
}

/** A list from an array, a JSON array string, or a comma-separated string. */
function toList(value: unknown): unknown[] | null {
  const v = maybeJson(value);
  if (v === undefined) return null;
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return null;
}

export function parseRouteTitle(value: unknown): RouteParseResult<string> {
  if (typeof value !== 'string') return bad('title', 'required');
  const title = value.trim().replace(/\s+/g, ' ');
  if (!title) return bad('title', 'required');
  if (title.length < ROUTE_LIMITS.titleMin) return bad('title', 'too_short');
  if (title.length > ROUTE_LIMITS.titleMax) return bad('title', 'too_long');
  return { ok: true, value: title };
}

/**
 * Validates a route body. `create` requires title and sports (and, without a GPX, the town and
 * the distance). `hasGpx`: the stats come from the file, so typing them is `not_applicable`.
 * Numbers may arrive as strings and lists as arrays, JSON strings or comma lists (multipart).
 */
export function parseRoutePayload(
  body: Record<string, unknown>,
  { mode, hasGpx }: { mode: 'create' | 'update'; hasGpx: boolean }
): RouteParseResult<RoutePayload> {
  const out: RoutePayload = {};
  const sent = (k: string) => body[k] !== undefined;

  if (mode === 'create' || sent('title')) {
    const title = parseRouteTitle(body.title);
    if (!title.ok) return title;
    out.title = title.value;
  }
  if (sent('description')) {
    const d = optionalText('description', body.description, ROUTE_LIMITS.descriptionMax);
    if (!d.ok) return d;
    out.description = d.value;
  }

  if (mode === 'create' || sent('sports')) {
    const list = toList(body.sports);
    if (list === null) return bad('sports', isEmpty(body.sports) ? 'required' : 'invalid');
    if (list.length === 0) return bad('sports', 'required');
    if (list.length > ROUTE_LIMITS.sportsMax) return bad('sports', 'too_many');
    const seen = new Set<SportSlug>();
    for (const [i, s] of list.entries()) {
      if (!isSportSlug(s)) return bad('sports', 'invalid', i);
      if (seen.has(s)) return bad('sports', 'duplicate', i);
      seen.add(s);
    }
    out.sports = [...seen];
  }

  if (sent('difficulty')) {
    if (isEmpty(body.difficulty)) out.difficulty = null;
    else if (isLevel(body.difficulty)) out.difficulty = body.difficulty;
    else return bad('difficulty', 'invalid');
  }
  if (sent('terrain')) {
    const list = isEmpty(body.terrain) ? [] : toList(body.terrain);
    if (list === null) return bad('terrain', 'invalid');
    const seen = new Set<RouteTerrain>();
    for (const [i, t] of list.entries()) {
      if (!isRouteTerrain(t)) return bad('terrain', 'invalid', i);
      seen.add(t);
    }
    out.terrain = [...seen];
  }
  if (sent('routeType')) {
    if (isEmpty(body.routeType)) out.routeType = null;
    else if (isRouteType(body.routeType)) out.routeType = body.routeType;
    else return bad('routeType', 'invalid');
  }
  if (sent('url')) {
    const u = optionalText('url', body.url, ROUTE_LIMITS.urlMax);
    if (!u.ok) return u;
    if (u.value !== null) {
      try {
        const url = new URL(u.value);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return bad('url', 'invalid');
      } catch {
        return bad('url', 'invalid');
      }
    }
    out.url = u.value;
  }

  if (sent('municipalityId')) {
    if (isEmpty(body.municipalityId)) {
      if (mode === 'update') return bad('municipalityId', 'required');
    } else if (!isMunicipalityId(body.municipalityId)) {
      return bad('municipalityId', 'invalid');
    } else {
      out.municipalityId = body.municipalityId;
    }
  }

  // Stats: typed only for manual routes.
  if (hasGpx) {
    for (const key of ROUTE_GPX_STAT_KEYS) if (sent(key)) return bad(key, 'not_applicable');
  } else {
    if (sent('startLatitude') || sent('startLongitude')) {
      const lat = toNumber(body.startLatitude);
      const lng = toNumber(body.startLongitude);
      if (lat === undefined || (lat !== null && (lat < -90 || lat > 90))) return bad('startLatitude', 'invalid');
      if (lng === undefined || (lng !== null && (lng < -180 || lng > 180))) return bad('startLongitude', 'invalid');
      if ((lat === null) !== (lng === null)) return bad(lat === null ? 'startLatitude' : 'startLongitude', 'required');
      out.startLatitude = lat === null ? null : Math.round(lat * 1e6) / 1e6;
      out.startLongitude = lng === null ? null : Math.round(lng * 1e6) / 1e6;
    }
    if (sent('distanceKm')) {
      const d = toNumber(body.distanceKm);
      if (d === undefined || (d !== null && d <= 0)) return bad('distanceKm', 'invalid');
      if (d !== null && d > ROUTE_LIMITS.maxDistanceKm) return bad('distanceKm', 'too_many');
      out.distanceKm = d === null ? null : Math.round(d * 100) / 100;
    }
    for (const key of ['elevationGainM', 'elevationLossM'] as const) {
      if (!sent(key)) continue;
      const v = optionalInt(key, body[key], 0, ROUTE_LIMITS.maxElevationM);
      if (!v.ok) return v;
      out[key] = v.value;
    }
    if (sent('maxAltitudeM')) {
      const v = optionalInt('maxAltitudeM', body.maxAltitudeM, ROUTE_LIMITS.minAltitudeM, ROUTE_LIMITS.maxAltitudeM);
      if (!v.ok) return v;
      out.maxAltitudeM = v.value;
    }
    if (mode === 'create') {
      if (!out.municipalityId) return bad('municipalityId', 'required');
      if (out.distanceKm === undefined || out.distanceKm === null) return bad('distanceKm', 'required');
    }
  }

  if (sent('estimatedMinutes') && !isEmpty(body.estimatedMinutes)) {
    const raw = maybeJson(body.estimatedMinutes);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('estimatedMinutes', 'invalid');
    const minutes: Partial<Record<SportSlug, number | null>> = {};
    for (const [sport, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!isSportSlug(sport)) return bad('estimatedMinutes', 'invalid');
      const v = optionalInt('estimatedMinutes', value, 1, MEETUP_MAX_ESTIMATED_MINUTES);
      if (!v.ok) return v;
      minutes[sport] = v.value;
    }
    out.estimatedMinutes = minutes;
  } else if (sent('estimatedMinutes')) {
    out.estimatedMinutes = {};
  }

  return { ok: true, value: out };
}

/** Slug base from a title (accent-stripped, `-` separated, ≤ 120). The backend appends an id suffix. */
export function slugifyRouteTitle(title: string): string {
  const base = normalizeSearch(title)
    .replace(/ñ/g, 'n')
    .replace(/ç/g, 'c')
    .replace(/ /g, '-')
    .slice(0, 120)
    .replace(/-+$/g, '');
  return base || 'route';
}

/** What routes.slug can hold (also used to tell a slug from an id). */
export const isRouteSlug = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 180;

/** Formats minutes as "2 h 05" / "45 min" (UI helper). */
export function formatRouteMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  return `${h} h ${String(minutes % 60).padStart(2, '0')}`;
}
