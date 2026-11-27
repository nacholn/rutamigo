import { randomBytes } from 'crypto';
import { mkdir, unlink } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import {
  ACCEPTED_IMAGE_FORMATS,
  FOLDER_SIZES,
  IMAGE_LIMITS,
  IMAGE_WIDTHS,
  isImageFolder,
  isImagePathBase,
  type ImageFolder,
} from '@rutamigo/config';
import { env } from './env';
import { FileValidationError, ensurePathWithinBase } from './local-files';

/**
 * Uploaded photos on local disk, in WebP sizes (ported from ComuniJob's local-images.ts).
 * Each photo is written once per size of its folder (FOLDER_SIZES in @rutamigo/config, never
 * upscaled) as `{folder}/{entityId}/{imageId}_{width}.webp`; the database keeps only the path
 * base `{folder}/{entityId}/{imageId}` and URLs are rebuilt with `imageUrl()`.
 *
 * Served as `/uploads/images/...`: in development the backend serves `public/images` at
 * `/images` and the web / admin rewrite `/uploads/:path*`; in PRE/PRO the `ra-static-files`
 * nginx serves the same volume (docs/deployment/STATIC_FILES.md). There is no login there, so
 * every image id is random and cannot be guessed.
 */

const ACCEPTED = new Set<string>(ACCEPTED_IMAGE_FORMATS);
const ALL_WIDTHS = Object.values(IMAGE_WIDTHS);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export { isImagePathBase };

export function imagesBasePath(): string {
  return env.imagesStoragePath || join(process.cwd(), 'public', 'images');
}

/**
 * Size, then the real bytes: sharp must recognise a format we accept. The declared content type
 * is never trusted. HEIC only passes if this sharp build can decode it.
 */
export async function validateImage(buffer: Buffer): Promise<void> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new FileValidationError('The photo is empty', 'required');
  }
  if (buffer.length > IMAGE_LIMITS.maxBytes) {
    throw new FileValidationError('Each photo must be 10 MB or less', 'too_large', 413);
  }
  let format: string | undefined;
  try {
    format = (await sharp(buffer).metadata()).format;
  } catch {
    throw new FileValidationError('The file is not a photo', 'invalid_image');
  }
  if (!format || !ACCEPTED.has(format)) {
    throw new FileValidationError('The file is not a photo', 'invalid_image');
  }
}

/**
 * Validates the photo and writes the sizes of its folder. Returns the path base to store.
 * A failure halfway removes the sizes already written.
 */
export async function processAndSaveImage(buffer: Buffer, folder: ImageFolder, entityId: string): Promise<string> {
  if (!isImageFolder(folder)) throw new Error('Invalid image folder');
  if (!UUID_RE.test(entityId)) throw new Error('Invalid entity id');
  await validateImage(buffer);

  const entity = entityId.toLowerCase();
  const imageId = `${Date.now().toString(36)}-${randomBytes(8).toString('hex')}`;
  const pathBase = `${folder}/${entity}/${imageId}`;
  const base = imagesBasePath();
  const dir = join(base, folder, entity);
  ensurePathWithinBase(base, dir);
  await mkdir(dir, { recursive: true });

  try {
    for (const size of FOLDER_SIZES[folder]) {
      const width = IMAGE_WIDTHS[size];
      await sharp(buffer)
        .rotate() // honour the EXIF orientation of phone photos; the metadata is then dropped
        .resize({ width, withoutEnlargement: true, fit: 'inside' })
        .webp({ quality: 80, effort: 4 })
        .toFile(join(dir, `${imageId}_${width}.webp`));
    }
  } catch (error) {
    await deleteLocalImage(pathBase).catch(() => undefined);
    // Disk problems (ENOSPC, EACCES…) are ours: a 500, not the user's photo.
    if (typeof (error as NodeJS.ErrnoException)?.code === 'string') throw error;
    throw new FileValidationError('The photo could not be processed', 'invalid_image');
  }
  return pathBase;
}

/** Deletes every size of a stored image. Missing files are fine; foreign paths throw. */
export async function deleteLocalImage(pathBase: string): Promise<void> {
  if (!isImagePathBase(pathBase)) throw new Error('Invalid image path');
  const base = imagesBasePath();
  await Promise.all(
    ALL_WIDTHS.map(async (width) => {
      const absolute = join(base, `${pathBase}_${width}.webp`);
      ensurePathWithinBase(base, absolute);
      try {
        await unlink(absolute);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    })
  );
}

/**
 * Best-effort cleanup after a failed insert, a replaced image or a deleted row. Never throws.
 * Values that are not one of our path bases (empty, legacy URLs) are skipped: not our files.
 */
export async function deleteLocalImagesQuietly(pathBases: (string | null | undefined)[]): Promise<void> {
  await Promise.all(
    pathBases
      .filter((p): p is string => isImagePathBase(p))
      .map((p) => deleteLocalImage(p).catch((error) => console.error('[Images] delete error:', error)))
  );
}
