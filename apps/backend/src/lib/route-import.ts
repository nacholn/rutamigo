import {
  DEMO_IMPORT_LIMITS,
  ROUTE_LIMITS,
  isDemoGroupSlug,
  normalizeDemoEmail,
  parseRoutePayload,
  type DemoImportItemResult,
  type DemoImportPhoto,
  type DemoImportResult,
  type RoutePayload,
} from '@rutamigo/config';
import { query } from './db';
import { analyseGpx, buildGpx, sanitizeGpxName, type GpxAnalysis } from './gpx';
import {
  activeUserIdsByEmail,
  attachImportedImage,
  checkEnvelope,
  invalidRow,
  isPlainObject,
  isReportRow,
  parseImportPhoto,
  unknownKey,
  type Checked,
} from './import-common';
import { FileValidationError } from './local-files';
import { insertRouteImages } from './route-images';
import { createRoute } from './route-write';

/**
 * Import of routes from a JSON file (POST /api/webadmin/routes/import, seed data). Each item
 * carries its track as `[lat, lon, ele?]` points: the backend writes them as a GPX and creates
 * the route exactly like an upload (stats, polyline, map preview, nearest town, GPX download).
 * The creator is the email of an active profile; `groups` are group slugs the route is listed
 * in. Key: the title per creator (route slugs carry a random suffix).
 */

const PAYLOAD_FIELDS = ['title', 'description', 'sports', 'difficulty', 'terrain', 'routeType', 'municipalityId'] as const;
const ITEM_FIELDS: readonly string[] = [...PAYLOAD_FIELDS, 'creatorEmail', 'groups', 'points', 'photo'];

export interface PreparedRoute {
  index: number;
  key: string;
  title: string;
  payload: RoutePayload;
  creatorEmail: string;
  groups: string[];
  gpx: Buffer;
  analysis: GpxAnalysis;
  photo: DemoImportPhoto | null;
}

export type RouteBundleCheck = { ok: true; items: Checked<PreparedRoute>[] } | { ok: false; error: string; field: string };

const isCoordinate = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max;

/** `[[lat, lon, ele?], …]` within the limits, or null. */
function parsePoints(raw: unknown): number[][] | null {
  if (!Array.isArray(raw) || raw.length < DEMO_IMPORT_LIMITS.minPoints || raw.length > DEMO_IMPORT_LIMITS.maxPoints) {
    return null;
  }
  const points: number[][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2 || p.length > 3) return null;
    const [lat, lon, ele] = p as unknown[];
    if (!isCoordinate(lat, 90) || !isCoordinate(lon, 180)) return null;
    if (ele !== undefined) {
      if (typeof ele !== 'number' || ele < ROUTE_LIMITS.minAltitudeM || ele > ROUTE_LIMITS.maxAltitudeM) return null;
      points.push([lat, lon, ele]);
    } else {
      points.push([lat, lon]);
    }
  }
  return points;
}

function parseGroups(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > DEMO_IMPORT_LIMITS.maxRouteGroups) return null;
  if (!raw.every(isDemoGroupSlug)) return null;
  return [...new Set(raw)];
}

/** Validates the file and every item (the track is analysed here, so a bad one fails the dry run). */
export function checkRouteBundle(body: Record<string, unknown>): RouteBundleCheck {
  const envelope = checkEnvelope(body);
  if (!envelope.ok) return envelope;
  const seen = new Set<string>();
  const items = envelope.items.map((raw, index): Checked<PreparedRoute> => {
    const item = isPlainObject(raw) ? raw : {};
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const bad = (field: string) => invalidRow(index, title, title, field);
    if (!isPlainObject(raw)) return bad('item');
    const extra = unknownKey(item, ITEM_FIELDS);
    if (extra) return bad(extra);

    const fields = Object.fromEntries(PAYLOAD_FIELDS.filter((f) => item[f] !== undefined).map((f) => [f, item[f]]));
    const parsed = parseRoutePayload(fields, { mode: 'create', hasGpx: true });
    if (!parsed.ok) return bad(parsed.field);
    const creatorEmail = normalizeDemoEmail(item.creatorEmail);
    if (!creatorEmail) return bad('creatorEmail');
    const key = `${creatorEmail}:${parsed.value.title}`;
    if (seen.has(key)) return bad('title');
    seen.add(key);
    const groups = parseGroups(item.groups);
    if (!groups) return bad('groups');
    const photo = parseImportPhoto(item.photo, 'photo');
    if (!photo.ok) return bad(photo.field);
    const points = parsePoints(item.points);
    if (!points) return bad('points');

    const gpx = buildGpx(points, parsed.value.title!);
    let analysis: GpxAnalysis;
    try {
      analysis = analyseGpx(gpx);
    } catch (error) {
      if (error instanceof FileValidationError) return bad('points');
      throw error;
    }
    return {
      index,
      key: parsed.value.title!,
      title: parsed.value.title!,
      payload: parsed.value,
      creatorEmail,
      groups,
      gpx,
      analysis,
      photo: photo.value,
    };
  });
  return { ok: true, items };
}

async function routeExists(creator: string, title: string): Promise<boolean> {
  const result = await query(
    '/* import:route-exists */ SELECT 1 FROM routes WHERE created_by = $1 AND title = $2 AND deleted_at IS NULL',
    [creator, title]
  );
  return (result.rowCount ?? 0) > 0;
}

async function groupIdsBySlug(slugs: string[]): Promise<Map<string, string>> {
  if (slugs.length === 0) return new Map();
  const result = await query<{ id: string; slug: string }>(
    '/* import:groups-by-slug */ SELECT id, slug FROM groups WHERE slug = ANY($1::text[]) AND is_active',
    [slugs]
  );
  return new Map(result.rows.map((r) => [r.slug, r.id]));
}

async function attachPhoto(routeId: string, creator: string, photo: DemoImportPhoto): Promise<boolean> {
  return attachImportedImage(photo, 'routes', routeId, async (pathBase) => {
    const inserted = await insertRouteImages(creator, routeId, [pathBase]);
    if (!inserted.ok) throw new Error(`Route photo rejected (${inserted.status})`);
    await query('/* import:route-credit */ UPDATE routes SET main_image_credit = $1 WHERE id = $2 AND main_image_path_base = $3', [
      photo.credit,
      routeId,
      pathBase,
    ]);
  });
}

/** Runs a checked bundle, one route after another. */
export async function importRouteBundle(
  check: Extract<RouteBundleCheck, { ok: true }>,
  options: { dryRun: boolean }
): Promise<DemoImportResult> {
  const prepared = check.items.filter((i): i is PreparedRoute => !isReportRow(i));
  const people = await activeUserIdsByEmail([...new Set(prepared.map((i) => i.creatorEmail))]);
  const groups = await groupIdsBySlug([...new Set(prepared.flatMap((i) => i.groups))]);
  const results: DemoImportItemResult[] = [];

  for (const item of check.items) {
    if (isReportRow(item)) {
      results.push(item);
      continue;
    }
    const row = { index: item.index, key: item.key, title: item.title };
    try {
      const creator = people.get(item.creatorEmail);
      if (!creator) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: 'creatorEmail' });
        continue;
      }
      if (await routeExists(creator, item.title)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      const missing = item.groups.findIndex((slug) => !groups.has(slug));
      if (missing !== -1) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: `groups.${missing}` });
        continue;
      }
      if (options.dryRun) {
        results.push({ ...row, status: 'valid' });
        continue;
      }
      const created = await createRoute(
        creator,
        item.payload,
        { buffer: item.gpx, originalName: sanitizeGpxName(item.title) },
        item.analysis
      );
      if (!created.ok) {
        const field = typeof created.details.field === 'string' ? created.details.field : undefined;
        results.push({ ...row, status: 'failed', reason: field ? 'invalid' : 'error', ...(field ? { field } : {}) });
        continue;
      }
      for (const slug of item.groups) {
        await query(
          `/* import:route-group */ INSERT INTO group_routes (group_id, route_id, added_by, display_order)
           VALUES ($1, $2, $3, 0) ON CONFLICT DO NOTHING`,
          [groups.get(slug), created.id, creator]
        );
      }
      const withPhoto = item.photo ? await attachPhoto(created.id, creator, item.photo) : true;
      results.push({ ...row, status: 'created', id: created.id, ...(withPhoto ? {} : { reason: 'image' as const }) });
    } catch (error) {
      console.error('[RouteImport] item error:', error);
      results.push({ ...row, status: 'failed', reason: 'error' });
    }
  }
  return { dryRun: options.dryRun, items: results };
}
