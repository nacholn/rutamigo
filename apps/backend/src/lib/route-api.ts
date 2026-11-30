import type { NextRequest, NextResponse } from 'next/server';
import {
  FILE_LIMITS,
  GROUP_NEAR_DEFAULT_RADIUS_KM,
  GROUP_NEAR_MAX_RADIUS_KM,
  ROUTE_LIMITS,
  ROUTE_PAYLOAD_KEYS,
  isMunicipalityId,
  isRouteSlug,
  isSportSlug,
  type ApiResponse,
  type RouteFieldError,
} from '@rutamigo/config';
import { fail, readJson } from './api-response';
import { readForm, readSingleFile, rejectUnknownForm } from './form-data';
import { sanitizeGpxName } from './gpx';
import { FileValidationError } from './local-files';
import { getMunicipality, municipalitiesNear } from './municipalities';
import type { RouteFailure, GpxUpload } from './route-write';
import type { RouteFilters } from './routes';
import { MAX_NAME_QUERY_LENGTH } from './users';
import { isUuid } from './validation';

/** HTTP helpers shared by the route endpoints (private, public and webadmin). */

type Failure = NextResponse<ApiResponse>;

export const routeNotFound = () => fail('Route not found', 404, { reason: 'route_not_found' });
export const invalidRouteId = () => fail('Invalid route id', 400, { field: 'id' });
export const invalidRouteField = (e: RouteFieldError) =>
  fail('Invalid route data', 400, { field: e.field, code: e.code, ...(e.index === undefined ? {} : { index: e.index }) });
export const routeFailureResponse = (f: RouteFailure) => fail(f.error, f.status, f.details);
export const gpxErrorResponse = (error: FileValidationError) =>
  fail(error.message, error.status, { field: 'gpx', code: error.code });

/** Lower-cased UUID from a route param, or null. */
export const readRouteId = (value: unknown): string | null => (isUuid(value) ? value.toLowerCase() : null);

/** `:idOrSlug` → which one it is; null when it is neither. */
export function readIdOrSlug(value: unknown): { value: string; byId: boolean } | null {
  if (isUuid(value)) return { value: value.toLowerCase(), byId: true };
  return isRouteSlug(value) ? { value, byId: false } : null;
}

/** Keys that are lists in a multipart form (sent repeated: `sports=trail&sports=trekking`). */
const LIST_KEYS = new Set(['sports', 'terrain']);
const ALLOWED_FORM_KEYS = ['gpx', ...ROUTE_PAYLOAD_KEYS] as const;

export type RouteRequest =
  | { ok: true; body: Record<string, unknown>; gpx: GpxUpload | null }
  | { ok: false; response: Failure };

/**
 * Body of POST / PATCH: multipart (optional `gpx` file + the payload fields as strings;
 * `sports` / `terrain` repeated or JSON) or JSON (no GPX). Unknown keys → 400 { field }.
 * The GPX size is checked from file.size / Content-Length before anything is read (413).
 */
export async function readRouteRequest(
  request: NextRequest,
  { extraJsonKeys = [] as readonly string[] } = {}
): Promise<RouteRequest> {
  const type = request.headers.get('content-type') ?? '';
  if (type.toLowerCase().startsWith('multipart/form-data')) {
    const parsed = await readForm(request, { maxFiles: 1, maxBytes: FILE_LIMITS.gpxMaxBytes });
    if (!parsed.ok) return parsed;
    const form = parsed.form;
    const unknown = rejectUnknownForm(form, ALLOWED_FORM_KEYS);
    if (unknown) return { ok: false, response: unknown };

    let gpx: GpxUpload | null = null;
    if (form.has('gpx')) {
      const file = await readSingleFile(form, 'gpx', FILE_LIMITS.gpxMaxBytes);
      if (!file.ok) return file;
      const entry = form.get('gpx');
      gpx = { buffer: file.buffer, originalName: sanitizeGpxName(entry instanceof File ? entry.name : null) };
    }
    const body: Record<string, unknown> = {};
    for (const key of new Set(form.keys())) {
      if (key === 'gpx') continue;
      const values = form.getAll(key);
      if (values.some((v) => typeof v !== 'string')) return { ok: false, response: fail('Invalid field', 400, { field: key }) };
      body[key] = LIST_KEYS.has(key) && values.length > 1 ? values : values[0];
    }
    return { ok: true, body, gpx };
  }

  const body = await readJson(request);
  if (!body) return { ok: false, response: fail('Invalid JSON body', 400) };
  const allowed = new Set<string>([...ROUTE_PAYLOAD_KEYS, ...extraJsonKeys]);
  const unknownKey = Object.keys(body).find((k) => !allowed.has(k));
  if (unknownKey) return { ok: false, response: fail('Unknown field', 400, { field: unknownKey }) };
  return { ok: true, body, gpx: null };
}

/** Enough to cover every town within GROUP_NEAR_MAX_RADIUS_KM. */
const NEAR_TOWNS_LIMIT = 10000;

export type RouteFiltersResult = { ok: true; filters: RouteFilters } | { ok: false; field: string };

/**
 * Query string → filters: q, sport, municipalityId, near (municipalityId) + radiusKm,
 * distanceMin / distanceMax (km) and, in the private tier, mine=true and groupId.
 */
export async function parseRouteFilters(
  params: URLSearchParams,
  { tier }: { tier: 'private' | 'public' }
): Promise<RouteFiltersResult> {
  const bad = (field: string) => ({ ok: false, field }) as const;
  const get = (k: string) => params.get(k) || null;

  const q = get('q');
  if (q !== null && q.length > MAX_NAME_QUERY_LENGTH) return bad('q');
  const sport = get('sport');
  if (sport !== null && !isSportSlug(sport)) return bad('sport');
  const municipalityId = get('municipalityId');
  if (municipalityId !== null && !isMunicipalityId(municipalityId)) return bad('municipalityId');

  const distance = (key: string): number | null | undefined => {
    const raw = get(key);
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= ROUTE_LIMITS.maxDistanceKm ? n : undefined;
  };
  const distanceMin = distance('distanceMin');
  if (distanceMin === undefined) return bad('distanceMin');
  const distanceMax = distance('distanceMax');
  if (distanceMax === undefined) return bad('distanceMax');
  if (distanceMin !== null && distanceMax !== null && distanceMin > distanceMax) return bad('distanceMax');

  let mine = false;
  const rawMine = get('mine');
  if (rawMine !== null) {
    if (tier === 'public' || (rawMine !== 'true' && rawMine !== 'false')) return bad('mine');
    mine = rawMine === 'true';
  }
  const groupId = get('groupId');
  if (groupId !== null && (tier === 'public' || !isUuid(groupId))) return bad('groupId');

  let near: Map<string, number> | null = null;
  const nearId = get('near');
  const rawRadius = get('radiusKm');
  if (rawRadius !== null && nearId === null) return bad('near');
  if (nearId !== null) {
    if (!isMunicipalityId(nearId)) return bad('near');
    const radius = rawRadius === null ? GROUP_NEAR_DEFAULT_RADIUS_KM : Number(rawRadius);
    if (!Number.isFinite(radius) || radius <= 0 || radius > GROUP_NEAR_MAX_RADIUS_KM) return bad('radiusKm');
    const center = await getMunicipality(nearId);
    if (!center) return bad('near');
    const towns = await municipalitiesNear(center, radius, NEAR_TOWNS_LIMIT);
    near = new Map(towns.map((t) => [t.id, t.distanceKm]));
  }

  return {
    ok: true,
    filters: {
      q,
      sport: sport as RouteFilters['sport'],
      municipalityId,
      near,
      distanceMin,
      distanceMax,
      mine,
      groupId: groupId?.toLowerCase() ?? null,
    },
  };
}
