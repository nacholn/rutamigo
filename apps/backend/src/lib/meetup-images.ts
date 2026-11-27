import { IMAGE_LIMITS, type MeetupImage, type MeetupImagePage } from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { meetupFailures, type MeetupFailure } from './meetup-errors';
import { canUploadMeetupImages, getMeetupAccess, type MeetupAccess } from './meetups';

export { canUploadMeetupImages };
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import { getUserSummary, iso, toUserSummary, USER_SUMMARY_COLUMNS, USER_SUMMARY_JOIN, type UserSummaryRow } from './users';

/**
 * Meetup photos (`meetup_images`). Whoever sees the meetup sees them (oldest first, keyset on
 * (created_at, id), never photos by someone blocked either way nor by inactive accounts). The
 * organiser, signed-up participants (not the waitlist) and owner / admins of the meetup's group
 * add them, never on a cancelled meetup, up to IMAGE_LIMITS.meetupPhotosMax per meetup and
 * meetupPhotosPerUserMax per person. The uploader, the organiser and group owner / admins
 * delete them. The first photo becomes the cover (`meetups.main_image_path_base`) when the
 * meetup has none; deleting the cover moves it to the next photo (or clears it).
 *
 * Files are written before `insertMeetupImages` (the route deletes them if it fails) and deleted
 * after `deleteMeetupImage` commits.
 */

export interface ImageCounts {
  total: number;
  mine: number;
}

/** Photos the viewer can still add given the counts. */
export const remainingUploads = (c: ImageCounts): number =>
  Math.max(0, Math.min(IMAGE_LIMITS.meetupPhotosMax - c.total, IMAGE_LIMITS.meetupPhotosPerUserMax - c.mine));

/**
 * Why `count` more photos cannot be added, or null. 404 hidden · 409 meetup_cancelled ·
 * 403 not_allowed · 409 image_limit { scope: 'meetup' | 'user', max, remaining }.
 */
export function uploadFailure(a: MeetupAccess | null, c: ImageCounts, count: number): MeetupFailure | null {
  if (!a || !a.visible) return meetupFailures.notFound();
  if (a.status === 'cancelled') return meetupFailures.conflict('meetup_cancelled');
  if (!canUploadMeetupImages(a)) return meetupFailures.forbidden('not_allowed');
  if (c.total + count > IMAGE_LIMITS.meetupPhotosMax) {
    return meetupFailures.conflict('image_limit', {
      scope: 'meetup',
      max: IMAGE_LIMITS.meetupPhotosMax,
      remaining: remainingUploads(c),
    });
  }
  if (c.mine + count > IMAGE_LIMITS.meetupPhotosPerUserMax) {
    return meetupFailures.conflict('image_limit', {
      scope: 'user',
      max: IMAGE_LIMITS.meetupPhotosPerUserMax,
      remaining: remainingUploads(c),
    });
  }
  return null;
}

export async function countMeetupImages(db: Queryable, meetupId: string, viewer: string): Promise<ImageCounts> {
  const result = await db.query<{ total: string; mine: string }>(
    `/* meetup-image:counts */ SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE uploaded_by = $2) AS mine
     FROM meetup_images WHERE meetup_id = $1`,
    [meetupId, viewer]
  );
  return { total: Number(result.rows[0]?.total ?? 0), mine: Number(result.rows[0]?.mine ?? 0) };
}

interface ImageRow extends Omit<UserSummaryRow, 'user_id' | 'name'> {
  id: string;
  image_path_base: string;
  uploaded_by: string | null;
  created_at: Date;
  cursor_k: string;
  user_id: string | null;
  name: string | null;
}

const toImage = (row: ImageRow, viewer: string, access: MeetupAccess): MeetupImage => ({
  id: row.id,
  pathBase: row.image_path_base,
  uploadedBy: row.user_id && row.name !== null ? toUserSummary({ ...row, user_id: row.user_id, name: row.name }) : null,
  createdAt: iso(row.created_at) as string,
  canDelete: (row.uploaded_by !== null && row.uploaded_by === viewer) || access.canManage,
});

export type ListImagesResult = MeetupFailure | { ok: true; page: MeetupImagePage };

export async function listMeetupImages(
  viewer: string,
  meetupId: string,
  { limit, cursor }: CursorParams
): Promise<ListImagesResult> {
  const access = await getMeetupAccess(viewer, meetupId);
  if (!access || !access.visible) return meetupFailures.notFound();
  const [result, counts] = await Promise.all([
    query<ImageRow>(
      `/* meetup-image:list */ SELECT i.id, i.image_path_base, i.uploaded_by, i.created_at,
              ${cursorTimestampSql('i.created_at')} AS cursor_k, ${USER_SUMMARY_COLUMNS}
       FROM meetup_images i
       LEFT JOIN profiles p ON p.user_id = i.uploaded_by
       ${USER_SUMMARY_JOIN}
       WHERE i.meetup_id = $2
         AND (i.uploaded_by IS NULL OR (p.is_active AND ${blockedEitherWaySql('$1', 'i.uploaded_by')}))
         AND ($3::timestamptz IS NULL OR (i.created_at, i.id) > ($3::timestamptz, $4::uuid))
       ORDER BY i.created_at, i.id
       LIMIT $5`,
      [viewer, meetupId, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
    ),
    countMeetupImages({ query }, meetupId, viewer),
  ]);
  const canUpload = canUploadMeetupImages(access);
  return {
    ok: true,
    page: {
      ...toCursorPage(
        result.rows,
        limit,
        (row) => toImage(row, viewer, access),
        (row) => ({ k: row.cursor_k, id: row.id })
      ),
      canUpload,
      remaining: canUpload ? remainingUploads(counts) : 0,
    },
  };
}

/** Quick check before any file is processed (the insert checks again with the meetup locked). */
export async function checkMeetupUpload(viewer: string, meetupId: string, count: number): Promise<MeetupFailure | null> {
  const access = await getMeetupAccess(viewer, meetupId);
  const counts = access ? await countMeetupImages({ query }, meetupId, viewer) : { total: 0, mine: 0 };
  return uploadFailure(access, counts, count);
}

export type InsertImagesResult =
  | MeetupFailure
  | { ok: true; items: MeetupImage[]; mainImagePathBase: string | null };

/**
 * Inserts already-written photos with the meetup row locked (rights and limits checked again,
 * so two uploads can never pass a limit together). Sets the cover when there is none.
 */
export async function insertMeetupImages(viewer: string, meetupId: string, pathBases: string[]): Promise<InsertImagesResult> {
  const outcome = await withTransaction(async (db) => {
    const access = await getMeetupAccess(viewer, meetupId, db, { forUpdate: true });
    const failure = uploadFailure(access, await countMeetupImages(db, meetupId, viewer), pathBases.length);
    if (failure || !access) return failure ?? meetupFailures.notFound();
    const inserted = await db.query<{ id: string; image_path_base: string; created_at: Date }>(
      `/* meetup-image:insert */ INSERT INTO meetup_images (meetup_id, image_path_base, uploaded_by, display_order, created_at)
       SELECT $1, p.path, $3,
              (SELECT COALESCE(MAX(display_order), -1) FROM meetup_images WHERE meetup_id = $1) + p.ord,
              clock_timestamp()
       FROM unnest($2::text[]) WITH ORDINALITY AS p(path, ord)
       ORDER BY p.ord
       RETURNING id, image_path_base, created_at`,
      [meetupId, pathBases, viewer]
    );
    const cover = await db.query<{ main_image_path_base: string | null }>(
      `/* meetup-image:set-cover */ UPDATE meetups SET main_image_path_base = COALESCE(main_image_path_base, $2)
       WHERE id = $1 RETURNING main_image_path_base`,
      [meetupId, pathBases[0]]
    );
    return { ok: true as const, rows: inserted.rows, main: cover.rows[0]?.main_image_path_base ?? null };
  });
  if (!outcome.ok) return outcome;

  const author = await getUserSummary(viewer);
  const order = new Map(pathBases.map((p, i) => [p, i]));
  return {
    ok: true,
    items: [...outcome.rows]
      .sort((a, b) => (order.get(a.image_path_base) ?? 0) - (order.get(b.image_path_base) ?? 0))
      .map((row) => ({
        id: row.id,
        pathBase: row.image_path_base,
        uploadedBy: author,
        createdAt: iso(row.created_at) as string,
        canDelete: true,
      })),
    mainImagePathBase: outcome.main,
  };
}

export type DeleteImageResult =
  | MeetupFailure
  | { ok: true; id: string; pathBase: string; mainImagePathBase: string | null };

/**
 * Deletes the row (uploader, organiser, group owner / admins) and moves the cover when it was
 * this photo. The caller deletes the files after this commits.
 */
export async function deleteMeetupImage(viewer: string, meetupId: string, imageId: string): Promise<DeleteImageResult> {
  return withTransaction(async (db): Promise<DeleteImageResult> => {
    const access = await getMeetupAccess(viewer, meetupId, db, { forUpdate: true });
    if (!access || !access.visible) return meetupFailures.notFound();
    const target = await db.query<{ image_path_base: string; uploaded_by: string | null }>(
      '/* meetup-image:target */ SELECT image_path_base, uploaded_by FROM meetup_images WHERE id = $1 AND meetup_id = $2',
      [imageId, meetupId]
    );
    const image = target.rows[0];
    if (!image) return meetupFailures.missing('image_not_found');
    if (image.uploaded_by !== viewer && !access.canManage) return meetupFailures.forbidden('not_allowed');

    await db.query('/* meetup-image:delete */ DELETE FROM meetup_images WHERE id = $1 AND meetup_id = $2', [
      imageId,
      meetupId,
    ]);
    const cover = await db.query<{ main_image_path_base: string | null }>(
      `/* meetup-image:move-cover */ UPDATE meetups SET main_image_path_base = CASE
         WHEN main_image_path_base = $2 THEN (SELECT image_path_base FROM meetup_images
                                              WHERE meetup_id = $1 ORDER BY created_at, id LIMIT 1)
         ELSE main_image_path_base END
       WHERE id = $1 RETURNING main_image_path_base`,
      [meetupId, image.image_path_base]
    );
    return {
      ok: true,
      id: imageId,
      pathBase: image.image_path_base,
      mainImagePathBase: cover.rows[0]?.main_image_path_base ?? null,
    };
  });
}
