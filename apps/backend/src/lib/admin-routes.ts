import type { AdminRoute, AdminRouteDetail, AdminRouteStatus, PaginatedData } from '@rutamigo/config';
import { containsPattern } from './admin-users';
import { query, withTransaction } from './db';
import { countRouteReferences, deleteRouteFiles, hardDeleteRouteRow, routeFailures, type RouteFailure } from './route-write';
import { listRouteImageRows, ROUTE_DETAIL_COLUMNS, ROUTE_JOIN, toRouteDetailBase, toRouteSummary, type RouteDetailRow } from './routes';
import { iso } from './users';

/**
 * Routes in the admin panel: every route (also unpublished and soft-deleted ones), publish /
 * unpublish and edit (route-write.ts `updateRoute` with `asAdmin`), and hard delete only when no
 * meetup or series uses the route.
 */

const ADMIN_ROUTE_EXTRA = `p.name AS creator_name,
       (SELECT COUNT(*) FROM meetups mt WHERE mt.route_id = r.id) AS meetups_count,
       (SELECT COUNT(*) FROM group_routes gr WHERE gr.route_id = r.id) AS groups_count`;
const ADMIN_ROUTE_FROM = `FROM routes r ${ROUTE_JOIN} LEFT JOIN profiles p ON p.user_id = r.created_by`;

interface AdminRouteRow extends RouteDetailRow {
  creator_name: string | null;
  meetups_count: string | number;
  groups_count: string | number;
  total?: string | number;
}

const toAdminRoute = (row: AdminRouteRow): AdminRoute => ({
  ...toRouteSummary(row),
  createdBy: row.created_by && row.creator_name !== null ? { userId: row.created_by, name: row.creator_name } : null,
  deletedAt: iso(row.deleted_at),
  meetupsCount: Number(row.meetups_count ?? 0),
  groupsCount: Number(row.groups_count ?? 0),
  updatedAt: iso(row.updated_at) as string,
});

const STATUS_SQL: Record<AdminRouteStatus, string> = {
  all: 'TRUE',
  published: 'r.deleted_at IS NULL AND r.is_published',
  unpublished: 'r.deleted_at IS NULL AND NOT r.is_published',
  deleted: 'r.deleted_at IS NOT NULL',
};

/** Newest first; `search` matches title or slug (literal, case-insensitive). */
export async function listAdminRoutes({
  search,
  status,
  limit,
  offset,
}: {
  search: string;
  status: AdminRouteStatus;
  limit: number;
  offset: number;
}): Promise<PaginatedData<AdminRoute>> {
  const result = await query<AdminRouteRow>(
    `/* admin-route:list */ SELECT ${ROUTE_DETAIL_COLUMNS}, ${ADMIN_ROUTE_EXTRA}, COUNT(*) OVER () AS total
     ${ADMIN_ROUTE_FROM}
     WHERE ($1::text IS NULL OR r.title ILIKE $1 OR r.slug ILIKE $1) AND ${STATUS_SQL[status]}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $2 OFFSET $3`,
    [search ? containsPattern(search) : null, limit, offset]
  );
  return {
    items: result.rows.map(toAdminRoute),
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    limit,
    offset,
  };
}

export async function getAdminRoute(id: string): Promise<AdminRouteDetail | null> {
  const result = await query<AdminRouteRow>(
    `/* admin-route:detail */ SELECT ${ROUTE_DETAIL_COLUMNS}, ${ADMIN_ROUTE_EXTRA} ${ADMIN_ROUTE_FROM} WHERE r.id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) return null;
  const base = toRouteDetailBase(row);
  const images = await listRouteImageRows(id);
  return {
    ...toAdminRoute(row),
    description: base.description,
    url: base.url,
    polyline: base.polyline,
    pointsCount: base.pointsCount,
    mapImagePathBase: base.mapImagePathBase,
    gpxUrl: base.gpxUrl,
    gpxOriginalName: base.gpxOriginalName,
    images: images.map((i) => i.image_path_base),
  };
}

export type AdminDeleteResult = RouteFailure | { ok: true; id: string };

/** Hard delete with files; 409 route_in_use { meetups, series } while anything references it. */
export async function deleteAdminRoute(id: string): Promise<AdminDeleteResult> {
  const holder: { files: Awaited<ReturnType<typeof hardDeleteRouteRow>> } = { files: null };
  const outcome = await withTransaction(async (db): Promise<AdminDeleteResult> => {
    const locked = await db.query('/* admin-route:lock */ SELECT id FROM routes WHERE id = $1 FOR UPDATE', [id]);
    if (!locked.rows[0]) return routeFailures.notFound();
    const refs = await countRouteReferences(db, id);
    if (refs.meetups + refs.series > 0) return routeFailures.conflict('route_in_use', refs);
    holder.files = await hardDeleteRouteRow(db, id);
    return { ok: true, id };
  });
  if (outcome.ok && holder.files) await deleteRouteFiles(holder.files);
  return outcome;
}
