import type {
  CursorPage,
  GroupRouteList,
  PublicRouteDetail,
  RouteBoundingBox,
  RouteDetail,
  RouteDifficulty,
  RouteImage,
  RoutePolyline,
  RouteSport,
  RouteSummary,
  RouteTerrain,
  RouteType,
  SportSlug,
} from '@rutamigo/config';
import { ROUTE_LIMITS } from '@rutamigo/config';
import { query, type Queryable } from './db';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import { iso, nameMatchesSql, namePattern, toUserSummary, USER_SUMMARY_COLUMNS, USER_SUMMARY_JOIN, type UserSummaryRow } from './users';

/**
 * Routes as people see them (private and public tiers). Writes live in route-write.ts, photos in
 * route-images.ts, the admin panel in admin-routes.ts.
 *
 * Visibility:
 * - a deleted route (`deleted_at`, owner's soft delete) is invisible to everyone but the panel;
 * - a published route is visible to every signed-in person and to the public tier;
 * - an unpublished route (hidden from the panel) only to its owner and to active owner / admins
 *   of a group that lists it. Everything else answers 404, never 403.
 * Who edits: the owner and active owner / admins of a group that lists the route. Who deletes: the
 * owner only.
 */

// ── Columns and serializers ─────────────────────────────────────────────────────

/** Needs `routes r` + ROUTE_JOIN. */
export const ROUTE_SUMMARY_COLUMNS = `r.id, r.slug, r.title, r.municipality_id, rmun.name AS municipality_name,
       rmun.province_name, r.distance_km, r.elevation_gain_m, r.elevation_loss_m, r.max_altitude_m,
       r.min_altitude_m, r.route_type, r.difficulty, r.terrain, r.main_image_path_base,
       (r.gpx_file_path IS NOT NULL) AS has_gpx, r.is_published, r.created_at,
       COALESCE(
         (SELECT json_agg(json_build_object('sport', rs.sport, 'estimated_minutes', rs.estimated_minutes,
                                            'estimate_is_manual', rs.estimate_is_manual) ORDER BY rs.sport)
          FROM route_sports rs WHERE rs.route_id = r.id),
         '[]'
       ) AS sports`;

export const ROUTE_DETAIL_COLUMNS = `${ROUTE_SUMMARY_COLUMNS},
       r.description, r.url, r.start_latitude, r.start_longitude, r.end_latitude, r.end_longitude,
       r.bbox, r.polyline, r.points_count, r.map_image_path_base, r.gpx_file_path, r.gpx_original_name,
       r.updated_at, r.created_by, r.deleted_at, r.main_image_credit`;

export const ROUTE_JOIN = 'LEFT JOIN municipalities rmun ON rmun.id = r.municipality_id';

type Num = string | number | null;

export interface RouteSummaryRow {
  id: string;
  slug: string;
  title: string;
  municipality_id: string;
  municipality_name: string | null;
  province_name: string | null;
  distance_km: Num;
  elevation_gain_m: number | null;
  elevation_loss_m: number | null;
  max_altitude_m: number | null;
  min_altitude_m: number | null;
  route_type: RouteType | null;
  difficulty: RouteDifficulty | null;
  terrain: RouteTerrain[] | null;
  main_image_path_base: string | null;
  has_gpx: boolean;
  is_published: boolean;
  created_at: Date | string;
  sports: { sport: SportSlug; estimated_minutes: number | null; estimate_is_manual: boolean }[] | null;
}

export interface RouteDetailRow extends RouteSummaryRow {
  description: string | null;
  url: string | null;
  start_latitude: Num;
  start_longitude: Num;
  end_latitude: Num;
  end_longitude: Num;
  bbox: Num[] | null;
  polyline: RoutePolyline | null;
  points_count: number | null;
  map_image_path_base: string | null;
  gpx_file_path: string | null;
  gpx_original_name: string | null;
  updated_at: Date | string;
  created_by: string | null;
  deleted_at: Date | string | null;
  /** Absent in older fixtures. */
  main_image_credit?: string | null;
}

const num = (v: Num | undefined): number | null => (v === null || v === undefined ? null : Number(v));

export const toRouteSport = (s: { sport: SportSlug; estimated_minutes: number | null; estimate_is_manual: boolean }): RouteSport => ({
  sport: s.sport,
  estimatedMinutes: s.estimated_minutes === null ? null : Number(s.estimated_minutes),
  estimateIsManual: Boolean(s.estimate_is_manual),
});

export function toRouteSummary(row: RouteSummaryRow, distanceFromKm: number | null = null): RouteSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    municipality: { id: row.municipality_id, name: row.municipality_name ?? '', provinceName: row.province_name ?? '' },
    distanceKm: num(row.distance_km),
    elevationGainM: num(row.elevation_gain_m),
    elevationLossM: num(row.elevation_loss_m),
    maxAltitudeM: num(row.max_altitude_m),
    minAltitudeM: num(row.min_altitude_m),
    routeType: row.route_type,
    difficulty: row.difficulty,
    terrain: row.terrain ?? [],
    sports: (row.sports ?? []).map(toRouteSport),
    mainImagePathBase: row.main_image_path_base,
    hasGpx: Boolean(row.has_gpx),
    isPublished: Boolean(row.is_published),
    createdAt: iso(row.created_at) as string,
    distanceFromKm,
  };
}

function toBbox(value: Num[] | null): RouteBoundingBox | null {
  if (!value || value.length !== 4) return null;
  const [minLatitude, minLongitude, maxLatitude, maxLongitude] = value.map(Number);
  return { minLatitude, minLongitude, maxLatitude, maxLongitude };
}

/** Common part of the private and public detail. */
export function toRouteDetailBase(row: RouteDetailRow) {
  return {
    ...toRouteSummary(row),
    description: row.description,
    url: row.url,
    startLatitude: num(row.start_latitude),
    startLongitude: num(row.start_longitude),
    endLatitude: num(row.end_latitude),
    endLongitude: num(row.end_longitude),
    bbox: toBbox(row.bbox),
    polyline: Array.isArray(row.polyline) ? row.polyline : null,
    pointsCount: num(row.points_count),
    mapImagePathBase: row.map_image_path_base,
    gpxUrl: row.gpx_file_path,
    gpxOriginalName: row.gpx_original_name,
    mainImageCredit: row.main_image_credit ?? null,
    updatedAt: iso(row.updated_at) as string,
  };
}

// ── Access ──────────────────────────────────────────────────────────────────────

export interface RouteAccess {
  id: string;
  slug: string;
  createdBy: string | null;
  isPublished: boolean;
  deleted: boolean;
  isOwner: boolean;
  /** Active owner / admin of an active group that lists the route. */
  managesGroup: boolean;
  visible: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

/** Group-manager check for a route (`$route` = route id param, `$viewer` = viewer param). */
export const managesRouteGroupSql = (route: string, viewer: string) => `EXISTS (
         SELECT 1 FROM group_routes mgr
         JOIN groups mg ON mg.id = mgr.group_id AND mg.is_active
         JOIN group_members mgm ON mgm.group_id = mgr.group_id AND mgm.user_id = ${viewer}::uuid
              AND mgm.status = 'active' AND mgm.role IN ('owner', 'admin')
         WHERE mgr.route_id = ${route})`;

/**
 * The route as `viewer` relates to it, by id (or slug); null when it does not exist. With
 * `forUpdate` the route row is locked until the transaction ends.
 */
export async function getRouteAccess(
  viewer: string,
  idOrSlug: string,
  { byId = true, db = { query } as Queryable, forUpdate = false } = {}
): Promise<RouteAccess | null> {
  const result = await db.query<{
    id: string;
    slug: string;
    created_by: string | null;
    is_published: boolean;
    deleted: boolean;
    manages: boolean;
  }>(
    `/* route:access */ SELECT r.id, r.slug, r.created_by, r.is_published, (r.deleted_at IS NOT NULL) AS deleted,
            ${managesRouteGroupSql('r.id', '$2')} AS manages
     FROM routes r WHERE ${byId ? 'r.id = $1::uuid' : 'r.slug = $1'}${forUpdate ? ' FOR UPDATE OF r' : ''}`,
    [idOrSlug, viewer]
  );
  const row = result.rows[0];
  if (!row) return null;
  const isOwner = row.created_by !== null && row.created_by === viewer;
  const managesGroup = Boolean(row.manages);
  const deleted = Boolean(row.deleted);
  const visible = !deleted && (row.is_published || isOwner || managesGroup);
  return {
    id: row.id,
    slug: row.slug,
    createdBy: row.created_by,
    isPublished: row.is_published,
    deleted,
    isOwner,
    managesGroup,
    visible,
    canEdit: visible && (isOwner || managesGroup),
    canDelete: !deleted && isOwner,
  };
}

// ── Search ──────────────────────────────────────────────────────────────────────

export interface RouteFilters {
  q: string | null;
  sport: SportSlug | null;
  municipalityId: string | null;
  /** Towns within the `near` radius with their distance (km); null = no geo filter. */
  near: Map<string, number> | null;
  distanceMin: number | null;
  distanceMax: number | null;
  /** Private only: routes I created (also unpublished ones). */
  mine: boolean;
  /** Private only: routes a group lists (the route checked the group is visible). */
  groupId: string | null;
}

interface SearchRow extends RouteSummaryRow {
  cursor_k: string;
}

/**
 * Route search, newest first (keyset on created_at, id). `viewer` null = public tier: published
 * routes only. Private: published routes plus my own.
 */
export async function searchRoutes(
  viewer: string | null,
  filters: RouteFilters,
  { limit, cursor }: CursorParams
): Promise<CursorPage<RouteSummary>> {
  const isPublic = viewer === null;
  const visibility = isPublic
    ? '$1::uuid IS NULL AND r.is_published'
    : '(r.is_published OR r.created_by = $1::uuid)';
  const result = await query<SearchRow>(
    `/* route:search */ SELECT ${ROUTE_SUMMARY_COLUMNS}, ${cursorTimestampSql('r.created_at')} AS cursor_k
     FROM routes r
     ${ROUTE_JOIN}
     WHERE r.deleted_at IS NULL AND ${visibility}
       AND ($2::text IS NULL OR ${nameMatchesSql('r.title', '$2')})
       AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM route_sports fs WHERE fs.route_id = r.id AND fs.sport = $3))
       AND ($4::char(5) IS NULL OR r.municipality_id = $4)
       AND ($5::char(5)[] IS NULL OR r.municipality_id = ANY($5::char(5)[]))
       AND ($6::numeric IS NULL OR r.distance_km >= $6)
       AND ($7::numeric IS NULL OR r.distance_km <= $7)
       AND (NOT $8::boolean OR r.created_by = $1::uuid)
       AND ($9::uuid IS NULL OR EXISTS (SELECT 1 FROM group_routes fg WHERE fg.group_id = $9 AND fg.route_id = r.id))
       AND ($10::timestamptz IS NULL OR (r.created_at, r.id) < ($10::timestamptz, $11::uuid))
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $12`,
    [
      viewer,
      namePattern(filters.q),
      filters.sport,
      filters.municipalityId,
      filters.near ? [...filters.near.keys()] : null,
      filters.distanceMin,
      filters.distanceMax,
      isPublic ? false : filters.mine,
      isPublic ? null : filters.groupId,
      cursor?.k ?? null,
      cursor?.id ?? null,
      limit + 1,
    ]
  );
  return toCursorPage(
    result.rows,
    limit,
    (row) => toRouteSummary(row, filters.near?.get(row.municipality_id) ?? null),
    (row) => ({ k: row.cursor_k, id: row.id })
  );
}

// ── Detail ──────────────────────────────────────────────────────────────────────

interface ImageRow {
  id: string;
  image_path_base: string;
  uploaded_by: string | null;
  created_at: Date | string;
}

export async function listRouteImageRows(routeId: string, db: Queryable = { query }): Promise<ImageRow[]> {
  const result = await db.query<ImageRow>(
    `/* route:images */ SELECT id, image_path_base, uploaded_by, created_at FROM route_images
     WHERE route_id = $1 ORDER BY created_at, id LIMIT ${ROUTE_LIMITS.photosMax * 2}`,
    [routeId]
  );
  return result.rows;
}

export const toRouteImage = (row: ImageRow, viewer: string, canEdit: boolean): RouteImage => ({
  id: row.id,
  pathBase: row.image_path_base,
  createdAt: iso(row.created_at) as string,
  canDelete: canEdit || (row.uploaded_by !== null && row.uploaded_by === viewer),
});

/** Private detail by id or slug as `viewer` sees it; null when not visible (404). */
export async function getRouteDetail(viewer: string, idOrSlug: string, byId: boolean): Promise<RouteDetail | null> {
  const access = await getRouteAccess(viewer, idOrSlug, { byId });
  if (!access || !access.visible) return null;
  const [main, images, groups, creator] = await Promise.all([
    query<RouteDetailRow & { meetups_count: string | number }>(
      `/* route:detail */ SELECT ${ROUTE_DETAIL_COLUMNS},
              (SELECT COUNT(*) FROM meetups mt WHERE mt.route_id = r.id) AS meetups_count
       FROM routes r ${ROUTE_JOIN} WHERE r.id = $1`,
      [access.id]
    ),
    listRouteImageRows(access.id),
    query<{ id: string; slug: string; name: string }>(
      `/* route:groups */ SELECT g.id, g.slug, g.name FROM group_routes gr
       JOIN groups g ON g.id = gr.group_id AND g.is_active
       LEFT JOIN group_members me ON me.group_id = g.id AND me.user_id = $2::uuid
       WHERE gr.route_id = $1 AND (g.visibility = 'public' OR me.user_id IS NOT NULL)
       ORDER BY g.name, g.id`,
      [access.id, viewer]
    ),
    access.createdBy
      ? query<UserSummaryRow>(
          `/* route:creator */ SELECT ${USER_SUMMARY_COLUMNS} FROM profiles p ${USER_SUMMARY_JOIN}
           WHERE p.user_id = $1 AND p.is_active`,
          [access.createdBy]
        )
      : Promise.resolve({ rows: [] as UserSummaryRow[] }),
  ]);
  const row = main.rows[0];
  if (!row) return null;
  return {
    ...toRouteDetailBase(row),
    createdBy: creator.rows[0] ? toUserSummary(creator.rows[0]) : null,
    images: images.map((i) => toRouteImage(i, viewer, access.canEdit)),
    groups: groups.rows.map((g) => ({ id: g.id, slug: g.slug, name: g.name })),
    meetupsCount: Number(row.meetups_count ?? 0),
    permissions: { canEdit: access.canEdit, canDelete: access.canDelete, canUploadImages: access.canEdit },
  };
}

/** Public detail of a published, live route by slug; null otherwise. */
export async function getPublicRoute(slug: string): Promise<PublicRouteDetail | null> {
  const result = await query<RouteDetailRow & { creator_name: string | null }>(
    `/* route:public-detail */ SELECT ${ROUTE_DETAIL_COLUMNS},
            (SELECT p.name FROM profiles p WHERE p.user_id = r.created_by AND p.is_active) AS creator_name
     FROM routes r ${ROUTE_JOIN}
     WHERE r.slug = $1 AND r.is_published AND r.deleted_at IS NULL`,
    [slug]
  );
  const row = result.rows[0];
  if (!row) return null;
  const images = await listRouteImageRows(row.id);
  return {
    ...toRouteDetailBase(row),
    creatorName: row.creator_name,
    images: images.map((i) => i.image_path_base),
  };
}

// ── Group routes ────────────────────────────────────────────────────────────────

/** The routes a group lists (live and published, or unpublished for the group's managers). */
export async function listGroupRoutes(groupId: string, canManage: boolean): Promise<GroupRouteList> {
  const result = await query<RouteSummaryRow & { added_at: Date | string }>(
    `/* route:group-list */ SELECT ${ROUTE_SUMMARY_COLUMNS}, gr.created_at AS added_at
     FROM group_routes gr
     JOIN routes r ON r.id = gr.route_id
     ${ROUTE_JOIN}
     WHERE gr.group_id = $1 AND r.deleted_at IS NULL AND (r.is_published OR $2::boolean)
     ORDER BY gr.display_order, gr.created_at DESC, r.id
     LIMIT ${ROUTE_LIMITS.groupRoutesMax}`,
    [groupId, canManage]
  );
  return {
    items: result.rows.map((row) => ({ ...toRouteSummary(row), addedAt: iso(row.added_at) as string })),
    canManage,
    max: ROUTE_LIMITS.groupRoutesMax,
  };
}

export type AttachOutcome = 'route_not_found' | 'limit' | 'added' | 'already';

/**
 * Lists a route in a group (the caller checked the viewer manages the group). The route must be
 * live and visible to the viewer. The group row is locked so two attaches cannot pass the limit.
 */
export async function attachGroupRoute(db: Queryable, viewer: string, groupId: string, routeId: string): Promise<AttachOutcome> {
  const access = await getRouteAccess(viewer, routeId, { db });
  if (!access || !access.visible) return 'route_not_found';
  await db.query('/* route:group-lock */ SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
  const existing = await db.query('/* route:group-has */ SELECT 1 FROM group_routes WHERE group_id = $1 AND route_id = $2', [
    groupId,
    routeId,
  ]);
  if (existing.rows.length > 0) return 'already';
  const count = await db.query<{ count: string }>(
    '/* route:group-count */ SELECT COUNT(*) AS count FROM group_routes WHERE group_id = $1',
    [groupId]
  );
  if (Number(count.rows[0]?.count ?? 0) >= ROUTE_LIMITS.groupRoutesMax) return 'limit';
  await db.query(
    `/* route:group-attach */ INSERT INTO group_routes (group_id, route_id, added_by, display_order)
     VALUES ($1, $2, $3, 0) ON CONFLICT DO NOTHING`,
    [groupId, routeId, viewer]
  );
  return 'added';
}

/** Removes a route from a group; false when it was not listed. */
export async function detachGroupRoute(groupId: string, routeId: string): Promise<boolean> {
  const result = await query('/* route:group-detach */ DELETE FROM group_routes WHERE group_id = $1 AND route_id = $2', [
    groupId,
    routeId,
  ]);
  return (result.rowCount ?? 0) > 0;
}
