import { IMAGE_LIMITS, type GroupImage } from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { iso } from './users';

/**
 * Database side of the single images (avatar, group main image) and of the group gallery.
 * Files are written before and deleted after these calls (see image-api.ts): a row never points
 * at a file that is not there, and a file left behind by a crash is only an orphan.
 */

export type SwapResult = { found: false } | { found: true; old: string | null };

/** Sets profiles.avatar_path_base (null clears it) and returns the previous value. */
export async function swapAvatar(userId: string, pathBase: string | null): Promise<SwapResult> {
  return withTransaction(async (db) => {
    const current = await db.query<{ avatar_path_base: string | null }>(
      '/* image:avatar-lock */ SELECT avatar_path_base FROM profiles WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    if (!current.rows[0]) return { found: false };
    await db.query('/* image:avatar-set */ UPDATE profiles SET avatar_path_base = $1 WHERE user_id = $2', [
      pathBase,
      userId,
    ]);
    return { found: true, old: current.rows[0].avatar_path_base };
  });
}

/** Whether the user has a profile (checked before any file is written). */
export async function profileExists(userId: string): Promise<boolean> {
  const result = await query('/* image:profile-exists */ SELECT 1 FROM profiles WHERE user_id = $1', [userId]);
  return (result.rowCount ?? 0) > 0;
}

/**
 * Sets groups.main_image_path_base and returns the previous value. `activeOnly` (private tier)
 * ignores deactivated groups; the admin panel edits them too.
 */
export async function swapGroupMainImage(
  groupId: string,
  pathBase: string | null,
  { activeOnly }: { activeOnly: boolean }
): Promise<SwapResult> {
  return withTransaction(async (db) => {
    const current = await db.query<{ main_image_path_base: string | null }>(
      `/* image:group-main-lock */ SELECT main_image_path_base FROM groups
       WHERE id = $1${activeOnly ? ' AND is_active' : ''} FOR UPDATE`,
      [groupId]
    );
    if (!current.rows[0]) return { found: false };
    await db.query('/* image:group-main-set */ UPDATE groups SET main_image_path_base = $1, main_image_credit = NULL WHERE id = $2', [
      pathBase,
      groupId,
    ]);
    return { found: true, old: current.rows[0].main_image_path_base };
  });
}

// ── Group gallery (webadmin) ──────────────────────────────────────────────────────

interface GroupImageRow {
  id: string;
  image_path_base: string;
  display_order: number;
  created_at: Date;
}

const toGroupImage = (row: GroupImageRow): GroupImage => ({
  id: row.id,
  pathBase: row.image_path_base,
  displayOrder: Number(row.display_order),
  createdAt: iso(row.created_at) as string,
});

export async function listGroupImages(groupId: string, db: Queryable = { query }): Promise<GroupImage[]> {
  const result = await db.query<GroupImageRow>(
    `/* image:group-list */ SELECT id, image_path_base, display_order, created_at FROM group_images
     WHERE group_id = $1 ORDER BY display_order, created_at, id`,
    [groupId]
  );
  return result.rows.map(toGroupImage);
}

export async function countGroupImages(groupId: string, db: Queryable = { query }): Promise<number> {
  const result = await db.query<{ count: string }>(
    '/* image:group-count */ SELECT COUNT(*) AS count FROM group_images WHERE group_id = $1',
    [groupId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

export type AddGroupImagesResult = { kind: 'not_found' } | { kind: 'full'; remaining: number } | { kind: 'added' };

/**
 * Appends already-written photos to the gallery, with the group row locked so two uploads can
 * never pass the limit together. Throws on a database error (the caller deletes the files).
 */
export async function addGroupImages(groupId: string, pathBases: string[], uploadedBy: string): Promise<AddGroupImagesResult> {
  return withTransaction(async (db) => {
    const group = await db.query('/* image:group-lock */ SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
    if (!group.rows[0]) return { kind: 'not_found' };
    const count = await countGroupImages(groupId, db);
    const remaining = IMAGE_LIMITS.groupGalleryMax - count;
    if (pathBases.length > remaining) return { kind: 'full', remaining: Math.max(0, remaining) };
    const next = await db.query<{ next: number | string }>(
      '/* image:group-next-order */ SELECT COALESCE(MAX(display_order), -1) + 1 AS next FROM group_images WHERE group_id = $1',
      [groupId]
    );
    const first = Number(next.rows[0]?.next ?? 0);
    await db.query(
      `/* image:group-insert */ INSERT INTO group_images (group_id, image_path_base, uploaded_by, display_order)
       SELECT $1, p.path, $3, $4 + p.ord - 1 FROM unnest($2::text[]) WITH ORDINALITY AS p(path, ord)`,
      [groupId, pathBases, uploadedBy, first]
    );
    return { kind: 'added' };
  });
}

/** Deletes a gallery row and returns its path base (null when it is not in this group). */
export async function deleteGroupImage(groupId: string, imageId: string): Promise<string | null> {
  const result = await query<{ image_path_base: string }>(
    '/* image:group-delete */ DELETE FROM group_images WHERE id = $1 AND group_id = $2 RETURNING image_path_base',
    [imageId, groupId]
  );
  return result.rows[0]?.image_path_base ?? null;
}
