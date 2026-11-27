import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'path';
import { FILE_LIMITS, type ImageUploadErrorCode } from '@rutamigo/config';
import { env } from './env';

/**
 * Uploaded files on local disk (GPX tracks of routes), served as `/uploads/files/...`.
 *
 * - Development: the backend's Next.js serves `public/files` at `/files`; the web and the admin
 *   rewrite `/uploads/:path*` to the backend's `/:path*`.
 * - PRE/PRO: Traefik sends `/uploads/*` to the read-only `ra-static-files` nginx, which serves
 *   the same volume (docs/deployment/STATIC_FILES.md). nginx asks for no login, so every stored
 *   name is a random UUID that cannot be guessed.
 */

export const PUBLIC_FILES_PREFIX = '/uploads/files/';

/** A rejected upload: 400 (or 413 when too large) with a stable code for the web. */
export class FileValidationError extends Error {
  constructor(
    message: string,
    public readonly code: ImageUploadErrorCode,
    public readonly status: 400 | 413 = 400
  ) {
    super(message);
    this.name = 'FileValidationError';
  }
}

export function filesBasePath(): string {
  return env.filesStoragePath || join(process.cwd(), 'public', 'files');
}

/** Throws unless candidatePath is strictly inside basePath (path.relative also works on Windows). */
export function ensurePathWithinBase(basePath: string, candidatePath: string): void {
  const rel = relative(resolve(basePath), resolve(candidatePath));
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error('Invalid file path');
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** What routes.gpx_file_path stores. */
const GPX_PATH_RE = new RegExp(`^/uploads/files/routes/${UUID}/${UUID}\\.gpx$`);

export const isGpxFilePath = (value: unknown): value is string =>
  typeof value === 'string' && GPX_PATH_RE.test(value);

/**
 * Size, then the bytes: after an optional BOM and whitespace it must start like XML / GPX and
 * have a `<gpx` root near the start. The declared content type and file name are never trusted.
 */
export function validateGpx(buffer: Buffer): void {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new FileValidationError('The file is empty', 'required');
  }
  if (buffer.length > FILE_LIMITS.gpxMaxBytes) {
    throw new FileValidationError('The GPX file must be 10 MB or less', 'too_large', 413);
  }
  const head = buffer.subarray(0, 4096).toString('utf8').replace(/^﻿/, '').trimStart();
  if (!(head.startsWith('<?xml') || head.startsWith('<gpx')) || !/<gpx[\s>]/.test(head)) {
    throw new FileValidationError('The file is not a GPX track', 'invalid_file');
  }
}

/** Stores a GPX under routes/<routeId>/<uuid>.gpx and returns its public path. */
export async function saveRouteGpx(buffer: Buffer, routeId: string): Promise<string> {
  if (!UUID_RE.test(routeId)) throw new Error('Invalid route id');
  validateGpx(buffer);

  const base = filesBasePath();
  const dir = join(base, 'routes', routeId.toLowerCase());
  const absolute = join(dir, `${randomUUID()}.gpx`);
  ensurePathWithinBase(base, absolute);

  await mkdir(dir, { recursive: true });
  await writeFile(absolute, buffer, { flag: 'wx' });
  return PUBLIC_FILES_PREFIX + relative(base, absolute).split(sep).join('/');
}

/** Deletes a file stored by this module. Missing files are fine; foreign paths throw. */
export async function deleteStoredFile(publicPath: string | null | undefined): Promise<void> {
  if (!publicPath) return;
  if (!isGpxFilePath(publicPath)) throw new Error('Invalid file path');
  const base = filesBasePath();
  const absolute = join(base, publicPath.slice(PUBLIC_FILES_PREFIX.length));
  ensurePathWithinBase(base, absolute);
  try {
    await unlink(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
