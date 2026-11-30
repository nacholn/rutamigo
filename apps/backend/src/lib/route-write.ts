import { randomUUID } from 'node:crypto';
import {
  ROUTE_LIMITS,
  estimateMinutes,
  slugifyRouteTitle,
  type RoutePayload,
  type SportSlug,
} from '@rutamigo/config';
import { withTransaction, type Queryable } from './db';
import { analyseGpx, type GpxAnalysis } from './gpx';
import { deleteStoredFile, saveRouteGpx } from './local-files';
import { deleteLocalImagesQuietly, processAndSaveImage } from './local-images';
import { getMunicipality, nearestMunicipality } from './municipalities';
import { renderRouteMap } from './route-map';
import { getRouteAccess, type RouteAccess } from './routes';
import { activeSportSlugs } from './sports';
import { getProfileStates } from './users';

/**
 * Creating, editing and deleting routes. Files follow the image rule (image-api.ts): they are
 * written before the transaction, deleted if it fails, and the replaced ones are deleted only
 * after the commit, so a row never points at a missing file.
 */

export interface RouteFailure {
  ok: false;
  status: number;
  error: string;
  details: Record<string, unknown>;
}

const failure = (status: number, error: string, details: Record<string, unknown>): RouteFailure => ({
  ok: false,
  status,
  error,
  details,
});

export const routeFailures = {
  notFound: () => failure(404, 'Route not found', { reason: 'route_not_found' }),
  noProfile: () => failure(403, 'Profile required', { reason: 'no_profile' }),
  notEditor: () => failure(403, 'Only the owner or the admins of a group that lists it', { reason: 'not_route_editor' }),
  notOwner: () => failure(403, 'Only the owner', { reason: 'not_route_owner' }),
  field: (field: string, code: string, extra: Record<string, unknown> = {}) =>
    failure(400, 'Invalid route data', { field, code, ...extra }),
  conflict: (reason: string, extra: Record<string, unknown> = {}) =>
    failure(409, 'Not allowed in the current state', { reason, ...extra }),
};

export const isRouteFailure = (v: unknown): v is RouteFailure =>
  typeof v === 'object' && v !== null && (v as { ok?: unknown }).ok === false;

/** An uploaded GPX: its bytes and the name the browser sent (display only). */
export interface GpxUpload {
  buffer: Buffer;
  originalName: string | null;
}

// ── Files ───────────────────────────────────────────────────────────────────────

interface WrittenFiles {
  gpxPath: string;
  mapPathBase: string | null;
}

/**
 * Stores the GPX and renders the map preview. The map is best effort: a rendering problem is
 * logged and the route simply has no preview. A GPX write failure removes nothing (nothing else
 * was written yet) and throws.
 */
async function writeRouteFiles(routeId: string, gpx: GpxUpload, analysis: GpxAnalysis): Promise<WrittenFiles> {
  const gpxPath = await saveRouteGpx(gpx.buffer, routeId);
  let mapPathBase: string | null = null;
  try {
    const png = await renderRouteMap(analysis.polyline, analysis.isCircular);
    if (png) mapPathBase = await processAndSaveImage(png, 'routes', routeId);
  } catch (error) {
    console.error('[Routes] map preview error:', error);
  }
  return { gpxPath, mapPathBase };
}

async function removeFiles(files: { gpxPath?: string | null; images?: (string | null | undefined)[] }): Promise<void> {
  if (files.gpxPath) await deleteStoredFile(files.gpxPath).catch((error) => console.error('[Routes] GPX delete error:', error));
  if (files.images) await deleteLocalImagesQuietly(files.images);
}

// ── Shared checks ───────────────────────────────────────────────────────────────

/** 400 sports not_found unless every sport is active in the catalogue. */
async function checkSports(sports: SportSlug[] | undefined): Promise<RouteFailure | null> {
  if (!sports) return null;
  const active = await activeSportSlugs(sports);
  const index = sports.findIndex((s) => !active.has(s));
  return index === -1 ? null : routeFailures.field('sports', 'not_found', { index });
}

/** The start town: the one sent, else the nearest to the GPX start, else `fallback`. */
async function resolveMunicipality(
  sent: string | undefined,
  analysis: GpxAnalysis | null,
  fallback: string | null
): Promise<string | RouteFailure> {
  if (sent) return (await getMunicipality(sent)) ? sent : routeFailures.field('municipalityId', 'not_found');
  if (analysis) {
    const near = await nearestMunicipality(analysis.start.latitude, analysis.start.longitude, ROUTE_LIMITS.municipalityMaxKm);
    if (near) return near.id;
  }
  return fallback ?? routeFailures.field('municipalityId', 'required');
}

/** Analyses the GPX; FileValidationError is turned into 400 { field: 'gpx', code } by the route. */
export const analyseUpload = (gpx: GpxUpload | null): GpxAnalysis | null => (gpx ? analyseGpx(gpx.buffer) : null);

interface SportRow {
  sport: SportSlug;
  estimated_minutes: number | null;
  estimate_is_manual: boolean;
}

/**
 * The route_sports rows after a change: typed minutes (payload) win and become manual; null in
 * the payload goes back to automatic; otherwise a manual time is kept and an automatic one is
 * recomputed from the (new) distance and gain.
 */
export function resolveSportRows(
  sports: SportSlug[],
  current: SportRow[],
  typed: RoutePayload['estimatedMinutes'],
  distanceKm: number | null,
  gainM: number | null
): SportRow[] {
  return sports.map((sport) => {
    const prev = current.find((c) => c.sport === sport);
    const t = typed?.[sport];
    if (typeof t === 'number') return { sport, estimated_minutes: t, estimate_is_manual: true };
    if (t === undefined && prev?.estimate_is_manual && prev.estimated_minutes !== null) {
      return { sport, estimated_minutes: prev.estimated_minutes, estimate_is_manual: true };
    }
    return { sport, estimated_minutes: estimateMinutes(sport, distanceKm, gainM), estimate_is_manual: false };
  });
}

async function writeSportRows(db: Queryable, routeId: string, rows: SportRow[]): Promise<void> {
  await db.query('/* route:sports-clear */ DELETE FROM route_sports WHERE route_id = $1', [routeId]);
  await db.query(
    `/* route:sports-insert */ INSERT INTO route_sports (route_id, sport, estimated_minutes, estimate_is_manual)
     SELECT $1, s.sport, s.minutes, s.manual
     FROM unnest($2::varchar[], $3::integer[], $4::boolean[]) AS s(sport, minutes, manual)`,
    [routeId, rows.map((r) => r.sport), rows.map((r) => r.estimated_minutes), rows.map((r) => r.estimate_is_manual)]
  );
}

const bboxArray = (a: GpxAnalysis) => [a.bbox.minLatitude, a.bbox.minLongitude, a.bbox.maxLatitude, a.bbox.maxLongitude];

// ── Create ──────────────────────────────────────────────────────────────────────

export type CreateRouteResult = RouteFailure | { ok: true; id: string; slug: string };

/**
 * Creates a route owned by `viewer`: with a GPX (stats, start town, polyline and map preview
 * computed) or manual (typed stats). `payload` is already validated with parseRoutePayload
 * (mode create, hasGpx = gpx !== null); `analysis` comes from analyseUpload.
 */
export async function createRoute(
  viewer: string,
  payload: RoutePayload,
  gpx: GpxUpload | null,
  analysis: GpxAnalysis | null
): Promise<CreateRouteResult> {
  const profile = (await getProfileStates([viewer])).get(viewer);
  if (!profile) return routeFailures.noProfile();
  const sportsFailure = await checkSports(payload.sports);
  if (sportsFailure) return sportsFailure;
  const municipalityId = await resolveMunicipality(payload.municipalityId, analysis, null);
  if (isRouteFailure(municipalityId)) return municipalityId;

  const id = randomUUID();
  const slug = `${slugifyRouteTitle(payload.title ?? '')}-${id.slice(0, 8)}`;
  const files = gpx && analysis ? await writeRouteFiles(id, gpx, analysis) : null;

  const distanceKm = analysis ? analysis.distanceKm : (payload.distanceKm ?? null);
  const gainM = analysis ? analysis.elevationGainM : (payload.elevationGainM ?? null);
  const routeType = payload.routeType ?? (analysis ? (analysis.isCircular ? 'circular' : 'point_to_point') : null);

  try {
    await withTransaction(async (db) => {
      await db.query(
        `/* route:insert */ INSERT INTO routes (
           id, title, slug, description, municipality_id, start_latitude, start_longitude, end_latitude, end_longitude,
           distance_km, elevation_gain_m, elevation_loss_m, max_altitude_m, min_altitude_m, route_type, terrain,
           difficulty, gpx_file_path, gpx_original_name, url, bbox, polyline, points_count, map_image_path_base,
           main_image_path_base, is_published, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::text[], $17, $18, $19, $20,
                 $21::numeric[], $22::jsonb, $23, $24, $24, true, $25)`,
        [
          id,
          payload.title,
          slug,
          payload.description ?? null,
          municipalityId,
          analysis ? analysis.start.latitude : (payload.startLatitude ?? null),
          analysis ? analysis.start.longitude : (payload.startLongitude ?? null),
          analysis ? analysis.end.latitude : null,
          analysis ? analysis.end.longitude : null,
          distanceKm,
          gainM,
          analysis ? analysis.elevationLossM : (payload.elevationLossM ?? null),
          analysis ? analysis.maxAltitudeM : (payload.maxAltitudeM ?? null),
          analysis ? analysis.minAltitudeM : null,
          routeType,
          payload.terrain ?? [],
          payload.difficulty ?? null,
          files?.gpxPath ?? null,
          gpx?.originalName ?? null,
          payload.url ?? null,
          analysis ? bboxArray(analysis) : null,
          analysis ? JSON.stringify(analysis.polyline) : null,
          analysis ? analysis.pointsCount : null,
          files?.mapPathBase ?? null,
          viewer,
        ]
      );
      await writeSportRows(db, id, resolveSportRows(payload.sports ?? [], [], payload.estimatedMinutes, distanceKm, gainM));
    });
  } catch (error) {
    if (files) await removeFiles({ gpxPath: files.gpxPath, images: [files.mapPathBase] });
    throw error;
  }
  return { ok: true, id, slug };
}

// ── Update ──────────────────────────────────────────────────────────────────────

interface CurrentRouteRow {
  municipality_id: string;
  distance_km: string | number | null;
  elevation_gain_m: number | null;
  gpx_file_path: string | null;
  map_image_path_base: string | null;
  main_image_path_base: string | null;
  sports: SportRow[] | null;
}

/** Whether the stored route has a GPX (decides if typed stats are allowed). */
export async function routeHasGpx(db: Queryable, routeId: string): Promise<boolean> {
  const result = await db.query<{ has: boolean }>(
    '/* route:has-gpx */ SELECT (gpx_file_path IS NOT NULL) AS has FROM routes WHERE id = $1',
    [routeId]
  );
  return Boolean(result.rows[0]?.has);
}

/** Text / array columns a payload key writes (server-side whitelist). */
const SIMPLE_COLUMNS: Partial<Record<keyof RoutePayload, { column: string; cast?: string }>> = {
  title: { column: 'title' },
  description: { column: 'description' },
  difficulty: { column: 'difficulty' },
  terrain: { column: 'terrain', cast: '::text[]' },
  routeType: { column: 'route_type' },
  url: { column: 'url' },
  startLatitude: { column: 'start_latitude' },
  startLongitude: { column: 'start_longitude' },
  distanceKm: { column: 'distance_km' },
  elevationGainM: { column: 'elevation_gain_m' },
  elevationLossM: { column: 'elevation_loss_m' },
  maxAltitudeM: { column: 'max_altitude_m' },
};

export interface UpdateOptions {
  /** Admin panel: no permission check, also unpublished routes (never deleted ones). */
  asAdmin?: boolean;
  isPublished?: boolean;
}

export type UpdateRouteResult = RouteFailure | { ok: true; id: string };

/**
 * PATCH: only the sent fields change; `sports` replaces the list. A new GPX replaces the stats,
 * start / end, bbox, polyline, points and map preview (and the start town unless one is sent);
 * the old GPX and map files are deleted after the commit. The main image follows the map only
 * while it was the map (a photo stays the main image).
 */
export async function updateRoute(
  viewer: string,
  routeId: string,
  payload: RoutePayload,
  gpx: GpxUpload | null,
  analysis: GpxAnalysis | null,
  { asAdmin = false, isPublished }: UpdateOptions = {}
): Promise<UpdateRouteResult> {
  const sportsFailure = await checkSports(payload.sports);
  if (sportsFailure) return sportsFailure;
  if (payload.municipalityId && !(await getMunicipality(payload.municipalityId))) {
    return routeFailures.field('municipalityId', 'not_found');
  }
  const nearest =
    analysis && !payload.municipalityId
      ? await nearestMunicipality(analysis.start.latitude, analysis.start.longitude, ROUTE_LIMITS.municipalityMaxKm)
      : null;

  const files = gpx && analysis ? await writeRouteFiles(routeId, gpx, analysis) : null;
  let replaced: { gpx: string | null; map: string | null } = { gpx: null, map: null };

  try {
    const outcome = await withTransaction(async (db): Promise<UpdateRouteResult> => {
      const access = await getRouteAccess(viewer, routeId, { db, forUpdate: true });
      if (!access || access.deleted || (!asAdmin && !access.visible)) return routeFailures.notFound();
      if (!asAdmin && !access.canEdit) return routeFailures.notEditor();

      const current = await db.query<CurrentRouteRow>(
        `/* route:current */ SELECT r.municipality_id, r.distance_km, r.elevation_gain_m, r.gpx_file_path,
                r.map_image_path_base, r.main_image_path_base,
                COALESCE((SELECT json_agg(json_build_object('sport', rs.sport, 'estimated_minutes', rs.estimated_minutes,
                                                            'estimate_is_manual', rs.estimate_is_manual))
                          FROM route_sports rs WHERE rs.route_id = r.id), '[]') AS sports
         FROM routes r WHERE r.id = $1`,
        [routeId]
      );
      const row = current.rows[0];
      if (!row) return routeFailures.notFound();

      const sets: string[] = [];
      const params: unknown[] = [routeId];
      const set = (column: string, value: unknown, cast = '') => {
        params.push(value);
        sets.push(`${column} = $${params.length}${cast}`);
      };
      for (const [key, spec] of Object.entries(SIMPLE_COLUMNS) as [keyof RoutePayload, { column: string; cast?: string }][]) {
        if (payload[key] !== undefined) set(spec.column, payload[key], spec.cast);
      }
      if (payload.municipalityId) set('municipality_id', payload.municipalityId);
      else if (nearest) set('municipality_id', nearest.id);
      if (isPublished !== undefined) set('is_published', isPublished);

      let distanceKm = row.distance_km === null ? null : Number(row.distance_km);
      let gainM = row.elevation_gain_m;
      if (payload.distanceKm !== undefined) distanceKm = payload.distanceKm;
      if (payload.elevationGainM !== undefined) gainM = payload.elevationGainM;

      if (analysis && files) {
        distanceKm = analysis.distanceKm;
        gainM = analysis.elevationGainM;
        set('distance_km', analysis.distanceKm);
        set('elevation_gain_m', analysis.elevationGainM);
        set('elevation_loss_m', analysis.elevationLossM);
        set('max_altitude_m', analysis.maxAltitudeM);
        set('min_altitude_m', analysis.minAltitudeM);
        set('start_latitude', analysis.start.latitude);
        set('start_longitude', analysis.start.longitude);
        set('end_latitude', analysis.end.latitude);
        set('end_longitude', analysis.end.longitude);
        set('bbox', bboxArray(analysis), '::numeric[]');
        set('polyline', JSON.stringify(analysis.polyline), '::jsonb');
        set('points_count', analysis.pointsCount);
        set('gpx_file_path', files.gpxPath);
        set('gpx_original_name', gpx?.originalName ?? null);
        set('map_image_path_base', files.mapPathBase);
        params.push(files.mapPathBase);
        sets.push(
          `main_image_path_base = CASE WHEN main_image_path_base IS NULL OR main_image_path_base = map_image_path_base
                                       THEN $${params.length} ELSE main_image_path_base END`
        );
        if (payload.routeType === undefined && !row.gpx_file_path) {
          set('route_type', analysis.isCircular ? 'circular' : 'point_to_point');
        }
        replaced = { gpx: row.gpx_file_path, map: row.map_image_path_base };
      }

      if (sets.length > 0) {
        // Column names come only from SIMPLE_COLUMNS and the literals above; values are parameters.
        await db.query(`/* route:update */ UPDATE routes SET ${sets.join(', ')} WHERE id = $1`, params);
      }

      const statsChanged = payload.distanceKm !== undefined || payload.elevationGainM !== undefined || analysis !== null;
      if (payload.sports || payload.estimatedMinutes || statsChanged) {
        const currentSports = row.sports ?? [];
        const sports = payload.sports ?? currentSports.map((s) => s.sport).sort();
        await writeSportRows(db, routeId, resolveSportRows(sports, currentSports, payload.estimatedMinutes, distanceKm, gainM));
      }
      return { ok: true, id: routeId };
    });

    if (!outcome.ok) {
      if (files) await removeFiles({ gpxPath: files.gpxPath, images: [files.mapPathBase] });
      return outcome;
    }
  } catch (error) {
    if (files) await removeFiles({ gpxPath: files.gpxPath, images: [files.mapPathBase] });
    throw error;
  }

  // After the commit: the replaced GPX and map preview.
  if (files) await removeFiles({ gpxPath: replaced.gpx, images: [replaced.map] });
  return { ok: true, id: routeId };
}

/** Quick permission check before reading / processing an upload (the update checks again, locked). */
export async function checkRouteEditable(viewer: string, routeId: string): Promise<RouteFailure | RouteAccess> {
  const access = await getRouteAccess(viewer, routeId);
  if (!access || !access.visible) return routeFailures.notFound();
  if (!access.canEdit) return routeFailures.notEditor();
  return access;
}

// ── Delete ──────────────────────────────────────────────────────────────────────

export type DeleteRouteResult = RouteFailure | { ok: true; id: string; mode: 'soft' | 'hard' };

interface RouteFilesRow {
  gpx_file_path: string | null;
  map_image_path_base: string | null;
  main_image_path_base: string | null;
  images: string[] | null;
}

export async function countRouteReferences(db: Queryable, routeId: string): Promise<{ meetups: number; series: number }> {
  const result = await db.query<{ meetups: string; series: string }>(
    `/* route:references */ SELECT (SELECT COUNT(*) FROM meetups WHERE route_id = $1) AS meetups,
            (SELECT COUNT(*) FROM meetup_series WHERE route_id = $1) AS series`,
    [routeId]
  );
  return { meetups: Number(result.rows[0]?.meetups ?? 0), series: Number(result.rows[0]?.series ?? 0) };
}

/** Removes the row and returns its files (deleted by the caller after the commit). */
export async function hardDeleteRouteRow(db: Queryable, routeId: string): Promise<RouteFilesRow | null> {
  const files = await db.query<RouteFilesRow>(
    `/* route:files */ SELECT gpx_file_path, map_image_path_base, main_image_path_base,
            ARRAY(SELECT image_path_base FROM route_images WHERE route_id = $1) AS images
     FROM routes WHERE id = $1`,
    [routeId]
  );
  if (!files.rows[0]) return null;
  await db.query('/* route:delete */ DELETE FROM routes WHERE id = $1', [routeId]);
  return files.rows[0];
}

export async function deleteRouteFiles(files: RouteFilesRow): Promise<void> {
  await removeFiles({
    gpxPath: files.gpx_file_path,
    images: [files.map_image_path_base, files.main_image_path_base, ...(files.images ?? [])],
  });
}

/**
 * Owner only. A route that meetups or series use is soft-deleted (`deleted_at`, detached from
 * every group; the meetups keep their own distance / elevation and lose the link in the UI);
 * otherwise the row and its files are deleted.
 */
export async function deleteRoute(viewer: string, routeId: string): Promise<DeleteRouteResult> {
  const removed: { files: RouteFilesRow | null } = { files: null };
  const outcome = await withTransaction(async (db): Promise<DeleteRouteResult> => {
    const access = await getRouteAccess(viewer, routeId, { db, forUpdate: true });
    if (!access || !access.visible) return routeFailures.notFound();
    if (!access.canDelete) return routeFailures.notOwner();
    const refs = await countRouteReferences(db, routeId);
    if (refs.meetups + refs.series > 0) {
      await db.query('/* route:soft-delete */ UPDATE routes SET deleted_at = NOW() WHERE id = $1', [routeId]);
      await db.query('/* route:detach-all */ DELETE FROM group_routes WHERE route_id = $1', [routeId]);
      return { ok: true, id: routeId, mode: 'soft' };
    }
    removed.files = await hardDeleteRouteRow(db, routeId);
    return { ok: true, id: routeId, mode: 'hard' };
  });
  if (outcome.ok && removed.files) await deleteRouteFiles(removed.files);
  return outcome;
}
