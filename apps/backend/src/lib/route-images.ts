import { ROUTE_LIMITS, type RouteImage, type RouteImageList } from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { routeFailures, type RouteFailure } from './route-write';
import { getRouteAccess, listRouteImageRows, toRouteImage } from './routes';
import { iso } from './users';

/**
 * Route photos (`route_images`). Whoever sees the route sees them (oldest first, at most
 * ROUTE_LIMITS.photosMax). The owner and the managers of a group that lists the route add them;
 * the uploader, the owner and those managers delete them. The main image is the first photo, or
 * the generated map preview when there is none: the first photo replaces the map as main image,
 * and deleting the main photo moves it to the next one (or back to the map).
 */

async function countImages(db: Queryable, routeId: string): Promise<number> {
  const result = await db.query<{ count: string }>(
    '/* route:image-count */ SELECT COUNT(*) AS count FROM route_images WHERE route_id = $1',
    [routeId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

const limitFailure = (total: number) =>
  routeFailures.conflict('image_limit', { max: ROUTE_LIMITS.photosMax, remaining: Math.max(0, ROUTE_LIMITS.photosMax - total) });

export async function listRouteImages(viewer: string, routeId: string): Promise<RouteFailure | { ok: true; list: RouteImageList }> {
  const access = await getRouteAccess(viewer, routeId);
  if (!access || !access.visible) return routeFailures.notFound();
  const rows = await listRouteImageRows(routeId);
  return {
    ok: true,
    list: {
      items: rows.map((r) => toRouteImage(r, viewer, access.canEdit)),
      max: ROUTE_LIMITS.photosMax,
      canUpload: access.canEdit,
      remaining: access.canEdit ? Math.max(0, ROUTE_LIMITS.photosMax - rows.length) : 0,
    },
  };
}

/** Before any file is processed (the insert checks again with the route locked). */
export async function checkRouteUpload(viewer: string, routeId: string, count: number): Promise<RouteFailure | null> {
  const access = await getRouteAccess(viewer, routeId);
  if (!access || !access.visible) return routeFailures.notFound();
  if (!access.canEdit) return routeFailures.notEditor();
  const total = await countImages({ query }, routeId);
  return total + count > ROUTE_LIMITS.photosMax ? limitFailure(total) : null;
}

export type AddRouteImagesResult = RouteFailure | { ok: true; items: RouteImage[]; mainImagePathBase: string | null };

export async function insertRouteImages(viewer: string, routeId: string, pathBases: string[]): Promise<AddRouteImagesResult> {
  return withTransaction(async (db): Promise<AddRouteImagesResult> => {
    const access = await getRouteAccess(viewer, routeId, { db, forUpdate: true });
    if (!access || !access.visible) return routeFailures.notFound();
    if (!access.canEdit) return routeFailures.notEditor();
    const total = await countImages(db, routeId);
    if (total + pathBases.length > ROUTE_LIMITS.photosMax) return limitFailure(total);
    const inserted = await db.query<{ id: string; image_path_base: string; created_at: Date }>(
      `/* route:image-insert */ INSERT INTO route_images (route_id, image_path_base, uploaded_by, display_order, created_at)
       SELECT $1, p.path, $3,
              (SELECT COALESCE(MAX(display_order), -1) FROM route_images WHERE route_id = $1) + p.ord,
              clock_timestamp()
       FROM unnest($2::text[]) WITH ORDINALITY AS p(path, ord)
       ORDER BY p.ord
       RETURNING id, image_path_base, created_at`,
      [routeId, pathBases, viewer]
    );
    const cover = await db.query<{ main_image_path_base: string | null }>(
      `/* route:image-cover */ UPDATE routes SET main_image_path_base = CASE
         WHEN main_image_path_base IS NULL OR main_image_path_base IS NOT DISTINCT FROM map_image_path_base THEN $2
         ELSE main_image_path_base END,
         main_image_credit = CASE
         WHEN main_image_path_base IS NULL OR main_image_path_base IS NOT DISTINCT FROM map_image_path_base THEN NULL
         ELSE main_image_credit END
       WHERE id = $1 RETURNING main_image_path_base`,
      [routeId, pathBases[0]]
    );
    const order = new Map(pathBases.map((p, i) => [p, i]));
    return {
      ok: true,
      items: [...inserted.rows]
        .sort((a, b) => (order.get(a.image_path_base) ?? 0) - (order.get(b.image_path_base) ?? 0))
        .map((row) => ({ id: row.id, pathBase: row.image_path_base, createdAt: iso(row.created_at) as string, canDelete: true })),
      mainImagePathBase: cover.rows[0]?.main_image_path_base ?? null,
    };
  });
}

export type DeleteRouteImageResult =
  | RouteFailure
  | { ok: true; id: string; pathBase: string; mainImagePathBase: string | null };

/** Deletes the row (the caller deletes the files after the commit) and moves the main image. */
export async function deleteRouteImage(viewer: string, routeId: string, imageId: string): Promise<DeleteRouteImageResult> {
  return withTransaction(async (db): Promise<DeleteRouteImageResult> => {
    const access = await getRouteAccess(viewer, routeId, { db, forUpdate: true });
    if (!access || !access.visible) return routeFailures.notFound();
    const target = await db.query<{ image_path_base: string; uploaded_by: string | null }>(
      '/* route:image-target */ SELECT image_path_base, uploaded_by FROM route_images WHERE id = $1 AND route_id = $2',
      [imageId, routeId]
    );
    const image = target.rows[0];
    if (!image) return { ok: false, status: 404, error: 'Not found', details: { reason: 'image_not_found' } };
    if (image.uploaded_by !== viewer && !access.canEdit) {
      return { ok: false, status: 403, error: 'Not allowed', details: { reason: 'not_allowed' } };
    }
    await db.query('/* route:image-delete */ DELETE FROM route_images WHERE id = $1 AND route_id = $2', [imageId, routeId]);
    const cover = await db.query<{ main_image_path_base: string | null }>(
      `/* route:image-move-cover */ UPDATE routes SET main_image_path_base = CASE
         WHEN main_image_path_base = $2 THEN COALESCE(
           (SELECT image_path_base FROM route_images WHERE route_id = $1 ORDER BY created_at, id LIMIT 1),
           map_image_path_base)
         ELSE main_image_path_base END,
         main_image_credit = CASE WHEN main_image_path_base = $2 THEN NULL ELSE main_image_credit END
       WHERE id = $1 RETURNING main_image_path_base`,
      [routeId, image.image_path_base]
    );
    return { ok: true, id: imageId, pathBase: image.image_path_base, mainImagePathBase: cover.rows[0]?.main_image_path_base ?? null };
  });
}
