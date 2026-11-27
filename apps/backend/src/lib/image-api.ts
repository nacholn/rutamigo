import type { NextRequest, NextResponse } from 'next/server';
import { IMAGE_LIMITS, type ApiResponse, type ImageFolder } from '@rutamigo/config';
import { fail } from './api-response';
import { readFiles, readForm, readSingleFile, rejectUnknownForm } from './form-data';
import { deleteLocalImagesQuietly, processAndSaveImage } from './local-images';
import { FileValidationError } from './local-files';
import type { SwapResult } from './entity-images';

/**
 * Upload flow shared by the image routes. Every upload is tied to one entity the route has
 * already authorised; there is no generic upload endpoint.
 *
 *   1. read the multipart body (sizes from file.size / Content-Length first → 413);
 *   2. sharp validates and writes the sizes (bad bytes → 400 { field, code });
 *   3. the database row is written; if that fails the new files are deleted;
 *   4. only after the commit are the replaced / removed files deleted.
 */

type Failure = NextResponse<ApiResponse>;

export const fileErrorResponse = (error: FileValidationError, field: string): Failure =>
  fail(error.message, error.status, { field, code: error.code });

/** Steps 1–2 for one image in `field`. */
export async function receiveSingleImage(
  request: NextRequest,
  field: string,
  folder: ImageFolder,
  entityId: string,
  /** Runs after the body is read and before any file is written (e.g. "does the profile exist"). */
  precheck?: () => Promise<Failure | null>
): Promise<{ ok: true; pathBase: string } | { ok: false; response: Failure }> {
  const parsed = await readForm(request);
  if (!parsed.ok) return parsed;
  const unknown = rejectUnknownForm(parsed.form, [field]);
  if (unknown) return { ok: false, response: unknown };
  const file = await readSingleFile(parsed.form, field);
  if (!file.ok) return file;
  const blocked = precheck ? await precheck() : null;
  if (blocked) return { ok: false, response: blocked };
  try {
    return { ok: true, pathBase: await processAndSaveImage(file.buffer, folder, entityId) };
  } catch (error) {
    if (error instanceof FileValidationError) return { ok: false, response: fileErrorResponse(error, field) };
    throw error;
  }
}

/** Steps 1–2 for up to IMAGE_LIMITS.perRequestMax photos in `field` (all or nothing). */
export async function receiveImages(
  request: NextRequest,
  field: string,
  folder: ImageFolder,
  entityId: string,
  precheck?: (count: number) => Promise<Failure | null>
): Promise<{ ok: true; pathBases: string[] } | { ok: false; response: Failure }> {
  const parsed = await readForm(request, { maxFiles: IMAGE_LIMITS.perRequestMax });
  if (!parsed.ok) return parsed;
  const unknown = rejectUnknownForm(parsed.form, [field]);
  if (unknown) return { ok: false, response: unknown };
  const files = await readFiles(parsed.form, field, IMAGE_LIMITS.perRequestMax);
  if (!files.ok) return files;
  const blocked = precheck ? await precheck(files.buffers.length) : null;
  if (blocked) return { ok: false, response: blocked };

  const stored: string[] = [];
  try {
    for (const buffer of files.buffers) stored.push(await processAndSaveImage(buffer, folder, entityId));
    return { ok: true, pathBases: stored };
  } catch (error) {
    await deleteLocalImagesQuietly(stored);
    if (error instanceof FileValidationError) return { ok: false, response: fileErrorResponse(error, field) };
    throw error;
  }
}

/**
 * Step 3–4 for a single-image column: stores `pathBase`, deletes the new files if the write
 * fails or the entity is gone, and the previous image's files after the commit.
 * Returns false when the entity was not found.
 */
export async function commitSingleImage(pathBase: string, swap: (pathBase: string) => Promise<SwapResult>): Promise<boolean> {
  let outcome: SwapResult;
  try {
    outcome = await swap(pathBase);
  } catch (error) {
    await deleteLocalImagesQuietly([pathBase]);
    throw error;
  }
  if (!outcome.found) {
    await deleteLocalImagesQuietly([pathBase]);
    return false;
  }
  if (outcome.old && outcome.old !== pathBase) await deleteLocalImagesQuietly([outcome.old]);
  return true;
}

/** Clears a single-image column and deletes its files after the commit. False when not found. */
export async function clearSingleImage(swap: (pathBase: null) => Promise<SwapResult>): Promise<boolean> {
  const outcome = await swap(null);
  if (!outcome.found) return false;
  await deleteLocalImagesQuietly([outcome.old]);
  return true;
}
