import {
  FILE_LIMITS,
  GROUP_NEAR_DEFAULT_RADIUS_KM,
  ROUTE_GPX_STAT_KEYS,
  ROUTE_LIMITS,
  estimateMinutes,
  isLevel,
  isMunicipalityId,
  isRouteTerrain,
  isRouteType,
  isSportSlug,
  parseRoutePayload,
  type RouteDetail,
  type RouteErrorCode,
  type RouteField,
  type RouteFieldError,
  type RouteMunicipality,
  type RoutePayload,
  type RouteSport,
  type RouteTerrain,
  type SportSlug,
} from '@rutamigo/config';
import type { ApiResult } from './api';

/**
 * Routes on the web (docs/features/FEATURE_ROUTES.md, "Web"): paths, list filters, GPX checks
 * before uploading, the create / edit form (validated with the shared parseRoutePayload) and
 * error-code translation.
 */

// ── Paths ──────────────────────────────────────────────────────────────────────

export const privateRoutesPath = (locale: string) => `/${locale}/private/routes`;
export const privateRoutePath = (locale: string, slug: string) => `/${locale}/private/routes/${encodeURIComponent(slug)}`;
export const publicRoutePath = (locale: string, slug: string) => `/${locale}/routes/${encodeURIComponent(slug)}`;
export const newRoutePath = (locale: string) => `/${locale}/private/routes/new`;
export const groupRoutesPath = (locale: string, groupSlug: string) =>
  `/${locale}/private/groups/${encodeURIComponent(groupSlug)}/routes`;
/** The meetup wizard with this route preselected (`?route=<id>`). */
export const newMeetupWithRoutePath = (locale: string, routeId: string) =>
  `/${locale}/private/meetups/new?route=${encodeURIComponent(routeId)}`;

// ── Tabs and filters ───────────────────────────────────────────────────────────

export const ROUTES_TABS = ['explore', 'mine'] as const;
export type RoutesTab = (typeof ROUTES_TABS)[number];

export const readRoutesTab = (value: string | null | undefined): RoutesTab => (value === 'mine' ? 'mine' : 'explore');

/** Query-string filters of the route search ('' = any). `radius` '' = only that town. */
export const ROUTE_FILTER_DEFAULTS = {
  q: '',
  sport: '',
  municipality: '',
  radius: '',
  distanceMin: '',
  distanceMax: '',
};
export type RouteFilterValues = typeof ROUTE_FILTER_DEFAULTS;

export const ROUTE_RADIUS_OPTIONS = [10, 25, 50, 100] as const;

/** A radius from the URL, or null (that town only) when missing or not one of the options. */
export function readRouteRadius(value: string): number | null {
  const n = Number(value);
  return value && (ROUTE_RADIUS_OPTIONS as readonly number[]).includes(n) ? n : null;
}

const readKm = (value: string): number | null => {
  const text = value.trim().replace(',', '.');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 && n <= ROUTE_LIMITS.maxDistanceKm ? n : null;
};

/** The applied filters as GET /api/{private,public}/routes params (invalid values dropped). */
export function routeSearchParams(filters: RouteFilterValues, tab: RoutesTab = 'explore'): Record<string, string> {
  const params: Record<string, string> = {};
  if (tab === 'mine') params.mine = 'true';
  const q = filters.q.trim();
  if (q) params.q = q.slice(0, 100);
  if (isSportSlug(filters.sport)) params.sport = filters.sport;
  if (isMunicipalityId(filters.municipality)) {
    const radius = readRouteRadius(filters.radius);
    if (radius !== null) {
      params.near = filters.municipality;
      params.radiusKm = String(radius);
    } else {
      params.municipalityId = filters.municipality;
    }
  }
  let min = readKm(filters.distanceMin);
  let max = readKm(filters.distanceMax);
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  if (min !== null) params.distanceMin = String(min);
  if (max !== null) params.distanceMax = String(max);
  return params;
}

export { GROUP_NEAR_DEFAULT_RADIUS_KM };

// ── GPX files ──────────────────────────────────────────────────────────────────

/**
 * `accept` of the GPX input. `.gpx` alone greys out files that Android content providers
 * report as application/octet-stream (or without a type), so those types are listed too; the
 * content is checked by checkGpxFile and, for real, by the backend.
 */
export const GPX_ACCEPT = '.gpx,application/gpx+xml,application/xml,text/xml,application/octet-stream';

export const GPX_MAX_MB = Math.round(FILE_LIMITS.gpxMaxBytes / (1024 * 1024));

/** Local answer before uploading: 'ok' or why it can never work. */
export type GpxCheck = 'ok' | 'extension' | 'empty' | 'size' | 'not_xml';

const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
const baseNameOf = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').trim();

async function readHead(file: Blob, length: number): Promise<string> {
  const slice = file.slice(0, length);
  if (typeof slice.text === 'function') return slice.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(slice);
  });
}

/**
 * Whether a picked file may be a GPX: an explicit extension other than .gpx is refused (no
 * extension is fine: Android providers hand over "1000034"), then the size, then the first
 * bytes must start like XML (BOM and whitespace allowed). The parser is the backend's.
 */
export async function checkGpxFile(file: File, maxBytes: number = FILE_LIMITS.gpxMaxBytes): Promise<GpxCheck> {
  const ext = extensionOf(file.name);
  if (ext && ext !== 'gpx' && ext !== 'xml') return 'extension';
  if (file.size === 0) return 'empty';
  if (file.size > maxBytes) return 'size';
  try {
    const head = (await readHead(file, 256)).replace(/^﻿/, '').trimStart();
    if (!head.startsWith('<')) return 'not_xml';
  } catch {
    // Unreadable here: the backend decides.
  }
  return 'ok';
}

/**
 * The backend stores *.gpx names: a file without extension (or .xml) or without a type is
 * rewrapped as `<name>.gpx`, application/gpx+xml.
 */
export function normalizeGpxFile(file: File): File {
  if (extensionOf(file.name) === 'gpx' && file.type) return file;
  return new File([file], `${baseNameOf(file.name) || 'route'}.gpx`, { type: 'application/gpx+xml' });
}

/** GPX codes the backend answers (`{ field: 'gpx', code }`) plus the local ones. */
export type GpxErrorCode =
  | 'required'
  | 'too_many'
  | 'too_large'
  | 'invalid_file'
  | 'gpx_no_points'
  | 'gpx_too_many_points'
  | 'extension'
  | 'empty'
  | 'not_xml';

export const GPX_ERROR_CODES: readonly GpxErrorCode[] = [
  'required',
  'too_many',
  'too_large',
  'invalid_file',
  'gpx_no_points',
  'gpx_too_many_points',
  'extension',
  'empty',
  'not_xml',
];

export const gpxCheckError = (check: Exclude<GpxCheck, 'ok'>): GpxErrorCode => (check === 'size' ? 'too_large' : check);

/** Values of the GPX messages (routes.gpx.errors.*). */
export const GPX_ERROR_VALUES = { mb: GPX_MAX_MB, points: ROUTE_LIMITS.gpxMaxPoints };

// ── API errors ─────────────────────────────────────────────────────────────────

/** Keys under `routes.errors`. */
export type RouteErrorKey =
  | 'notFound'
  | 'noProfile'
  | 'notEditor'
  | 'notOwner'
  | 'notManager'
  | 'imageLimit'
  | 'groupRoutesLimit'
  | 'network'
  | 'generic';

export type RouteApiError =
  | { kind: 'gpx'; code: GpxErrorCode }
  | { kind: 'field'; error: RouteFieldError }
  | { kind: 'general'; key: RouteErrorKey; max?: number };

const FIELD_CODES: readonly RouteErrorCode[] = [
  'required',
  'invalid',
  'too_short',
  'too_long',
  'too_many',
  'duplicate',
  'not_applicable',
  'not_found',
];

/** A failed route call as something the form can show: a GPX error, a field error or a toast. */
export function routeApiError(result: ApiResult<unknown>): RouteApiError {
  if (result.ok) return { kind: 'general', key: 'generic' };
  const d = (result.details ?? {}) as { field?: unknown; code?: unknown; index?: unknown; reason?: unknown; max?: unknown };
  if (d.field === 'gpx' && typeof d.code === 'string' && (GPX_ERROR_CODES as readonly string[]).includes(d.code)) {
    return { kind: 'gpx', code: d.code as GpxErrorCode };
  }
  if (result.status === 413) return { kind: 'gpx', code: 'too_large' };
  if (typeof d.field === 'string' && d.field !== 'gpx' && typeof d.code === 'string' && (FIELD_CODES as readonly string[]).includes(d.code)) {
    return {
      kind: 'field',
      error: {
        field: d.field as RouteField,
        code: d.code as RouteErrorCode,
        ...(typeof d.index === 'number' ? { index: d.index } : {}),
      },
    };
  }
  const max = typeof d.max === 'number' ? d.max : undefined;
  switch (d.reason) {
    case 'route_not_found':
    case 'group_not_found':
      return { kind: 'general', key: 'notFound' };
    case 'no_profile':
      return { kind: 'general', key: 'noProfile' };
    case 'not_route_editor':
      return { kind: 'general', key: 'notEditor' };
    case 'not_route_owner':
      return { kind: 'general', key: 'notOwner' };
    case 'not_group_manager':
      return { kind: 'general', key: 'notManager' };
    case 'image_limit':
      return { kind: 'general', key: 'imageLimit', max: max ?? ROUTE_LIMITS.photosMax };
    case 'group_routes_limit':
      return { kind: 'general', key: 'groupRoutesLimit', max: max ?? ROUTE_LIMITS.groupRoutesMax };
  }
  if (result.status === 404) return { kind: 'general', key: 'notFound' };
  if (result.error === 'network' || result.status === 0) return { kind: 'general', key: 'network' };
  return { kind: 'general', key: 'generic' };
}

// ── Form ───────────────────────────────────────────────────────────────────────

export type RouteSource = 'gpx' | 'manual';

/** What the route form's inputs hold (strings, as typed). The GPX file is kept apart. */
export interface RouteFormDraft {
  source: RouteSource;
  title: string;
  description: string;
  sports: SportSlug[];
  difficulty: string;
  terrain: RouteTerrain[];
  routeType: string;
  url: string;
  municipality: RouteMunicipality | null;
  distanceKm: string;
  elevationGainM: string;
  elevationLossM: string;
  maxAltitudeM: string;
  /** Typed minutes per sport ('' = automatic). */
  estimates: Partial<Record<SportSlug, string>>;
}

export function emptyRouteDraft({ sports = [], municipality = null }: { sports?: SportSlug[]; municipality?: RouteMunicipality | null } = {}): RouteFormDraft {
  return {
    source: 'gpx',
    title: '',
    description: '',
    sports: sports.slice(0, ROUTE_LIMITS.sportsMax),
    difficulty: '',
    terrain: [],
    routeType: '',
    url: '',
    municipality,
    distanceKm: '',
    elevationGainM: '',
    elevationLossM: '',
    maxAltitudeM: '',
    estimates: {},
  };
}

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

/** The form of a stored route. Only manual estimates are typed; automatic ones are placeholders. */
export function routeDetailToDraft(route: RouteDetail): RouteFormDraft {
  const estimates: Partial<Record<SportSlug, string>> = {};
  for (const s of route.sports) if (s.estimateIsManual && s.estimatedMinutes !== null) estimates[s.sport] = String(s.estimatedMinutes);
  return {
    source: route.hasGpx ? 'gpx' : 'manual',
    title: route.title,
    description: route.description ?? '',
    sports: route.sports.map((s) => s.sport),
    difficulty: route.difficulty ?? '',
    terrain: [...route.terrain],
    routeType: route.routeType ?? '',
    url: route.url ?? '',
    municipality: route.municipality,
    distanceKm: str(route.distanceKm),
    elevationGainM: str(route.elevationGainM),
    elevationLossM: str(route.elevationLossM),
    maxAltitudeM: str(route.maxAltitudeM),
    estimates,
  };
}

/** Typed estimates of the chosen sports, as numbers-in-strings (parseRoutePayload checks them). */
function typedEstimates(draft: RouteFormDraft): Record<string, string> {
  const out: Record<string, string> = {};
  for (const sport of draft.sports) {
    const v = draft.estimates[sport]?.trim();
    if (v) out[sport] = v;
  }
  return out;
}

/**
 * The create body parseRoutePayload reads. With a GPX (`hasGpx`) the stats are never sent
 * (they come from the file); the town is optional then (the nearest one to the start is used).
 */
export function routeDraftBody(draft: RouteFormDraft, { hasGpx }: { hasGpx: boolean }): Record<string, unknown> {
  const body: Record<string, unknown> = {
    title: draft.title,
    description: draft.description,
    sports: draft.sports,
    difficulty: draft.difficulty,
    terrain: draft.terrain,
    routeType: draft.routeType,
    url: draft.url,
  };
  if (draft.municipality) body.municipalityId = draft.municipality.id;
  else if (!hasGpx) body.municipalityId = '';
  if (!hasGpx) {
    body.distanceKm = draft.distanceKm;
    body.elevationGainM = draft.elevationGainM;
    body.elevationLossM = draft.elevationLossM;
    body.maxAltitudeM = draft.maxAltitudeM;
  }
  const estimates = typedEstimates(draft);
  if (Object.keys(estimates).length) body.estimatedMinutes = estimates;
  return body;
}

/** Form errors: the shared parser's, plus "choose a GPX" when creating from a file without one. */
export type RouteFormError = { field: RouteField; code: RouteErrorCode | GpxErrorCode; index?: number };

/**
 * Every error parseRoutePayload finds (it stops at the first: the field is removed and the
 * body parsed again), plus a missing GPX. `mode: 'update'` validates a PATCH body instead.
 */
export function collectRouteErrors(
  body: Record<string, unknown>,
  options: { mode: 'create' | 'update'; hasGpx: boolean }
): RouteFormError[] {
  const errors: RouteFormError[] = [];
  const work = { ...body };
  for (let i = 0; i < 20; i++) {
    const result = parseRoutePayload(work, options);
    if (result.ok) break;
    if (errors.some((e) => e.field === result.field)) break;
    errors.push({ field: result.field, code: result.code, ...(result.index === undefined ? {} : { index: result.index }) });
    // A field that is required on create: stand in a valid value to look further.
    const standIn: Partial<Record<RouteField, unknown>> =
      options.mode === 'create' ? { title: 'Route', sports: ['running'], municipalityId: '28079', distanceKm: 1 } : {};
    if (result.field in standIn) work[result.field] = standIn[result.field];
    else delete work[result.field];
  }
  return errors;
}

export function validateRouteDraft(
  draft: RouteFormDraft,
  { gpxFile, hadGpx = false }: { gpxFile: File | null; hadGpx?: boolean }
): RouteFormError[] {
  const hasGpx = hadGpx || Boolean(gpxFile) || draft.source === 'gpx';
  const errors = collectRouteErrors(routeDraftBody(draft, { hasGpx }), { mode: 'create', hasGpx });
  if (draft.source === 'gpx' && !gpxFile && !hadGpx) errors.unshift({ field: 'gpx', code: 'required' });
  return errors;
}

/** The validated create payload (null with any error). */
export function routeCreatePayload(draft: RouteFormDraft, gpxFile: File | null): RoutePayload | null {
  const hasGpx = draft.source === 'gpx';
  if (hasGpx && !gpxFile) return null;
  const result = parseRoutePayload(routeDraftBody(draft, { hasGpx }), { mode: 'create', hasGpx });
  return result.ok ? result.value : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * PATCH body with only what changed. Stats only for a manual route that stays manual (a GPX
 * — stored or new — computes them). Estimates: a typed one that changed is sent as a number;
 * one that was typed and is now empty is sent as null (back to automatic).
 */
export function changedRouteBody(
  original: RouteFormDraft,
  draft: RouteFormDraft,
  { hasGpx }: { hasGpx: boolean }
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const text = ['title', 'description', 'difficulty', 'routeType', 'url'] as const;
  for (const key of text) if (original[key] !== draft[key]) body[key] = draft[key];
  if (!same(original.sports, draft.sports)) body.sports = draft.sports;
  if (!same([...original.terrain].sort(), [...draft.terrain].sort())) body.terrain = draft.terrain;
  if ((original.municipality?.id ?? '') !== (draft.municipality?.id ?? '') && draft.municipality) {
    body.municipalityId = draft.municipality.id;
  }
  if (!hasGpx) {
    for (const key of ROUTE_GPX_STAT_KEYS) {
      if (key === 'startLatitude' || key === 'startLongitude') continue;
      if (original[key] !== draft[key]) body[key] = draft[key];
    }
  }
  const minutes: Record<string, string | null> = {};
  for (const sport of draft.sports) {
    const before = original.estimates[sport]?.trim() ?? '';
    const now = draft.estimates[sport]?.trim() ?? '';
    if (before === now) continue;
    minutes[sport] = now || null;
  }
  if (Object.keys(minutes).length) body.estimatedMinutes = minutes;
  return body;
}

/** Validated PATCH body (parser output), or the errors. */
export function routeUpdatePayload(
  body: Record<string, unknown>,
  { hasGpx }: { hasGpx: boolean }
): { ok: true; value: RoutePayload } | { ok: false; errors: RouteFormError[] } {
  const result = parseRoutePayload(body, { mode: 'update', hasGpx });
  if (result.ok) return { ok: true, value: result.value };
  return { ok: false, errors: collectRouteErrors(body, { mode: 'update', hasGpx }) };
}

/**
 * The request body: JSON without a file; multipart with `gpx` + the payload as strings
 * (lists repeated, estimatedMinutes as JSON) when there is one.
 */
export function routeRequestInit(payload: RoutePayload, gpxFile: File | null, method: 'POST' | 'PATCH'): RequestInit & { json?: unknown } {
  if (!gpxFile) return { method, json: payload };
  const form = new FormData();
  form.append('gpx', gpxFile, gpxFile.name);
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (key === 'estimatedMinutes') {
      form.append(key, JSON.stringify(value));
    } else if (Array.isArray(value)) {
      if (value.length === 0) form.append(key, '');
      else for (const item of value) form.append(key, String(item));
    } else {
      form.append(key, value === null ? '' : String(value));
    }
  }
  return { method, body: form };
}

/** Number typed in a stat input (comma or dot), null when empty or not a number. */
export const statInput = (value: string): number | null => {
  const text = value.trim().replace(',', '.');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
};

/**
 * The automatic estimate shown as the placeholder of a sport's minutes: from the typed stats of
 * a manual route, from the stored stats of a GPX route, none while a new GPX waits to upload.
 */
export function estimatePlaceholder(
  sport: SportSlug,
  draft: RouteFormDraft,
  { stored, pendingGpx }: { stored?: { distanceKm: number | null; elevationGainM: number | null } | null; pendingGpx: boolean }
): number | null {
  if (pendingGpx) return null;
  if (draft.source === 'manual') return estimateMinutes(sport, statInput(draft.distanceKm), statInput(draft.elevationGainM));
  return stored ? estimateMinutes(sport, stored.distanceKm, stored.elevationGainM) : null;
}

/** A route sport's minutes, preferring the given sport (meetup), else the first with a value. */
export function routeSportMinutes(sports: readonly RouteSport[], sport?: SportSlug | ''): number | null {
  if (sport) return sports.find((s) => s.sport === sport)?.estimatedMinutes ?? null;
  return sports.find((s) => s.estimatedMinutes !== null)?.estimatedMinutes ?? null;
}

export const isRouteDifficulty = isLevel;
export { isRouteTerrain, isRouteType };
