import { IMAGE_LIMITS } from '@rutamigo/config';
import type { ApiResult } from './api';

/**
 * Picking and uploading photos (docs/features/FEATURE_IMAGES.md, "Web"). The backend decides
 * from the bytes (sharp), so the browser only filters what can never work (wrong format,
 * HEIC, too big) to answer before uploading 10 MB over a mobile connection.
 */

export type PhotoCheck = 'ok' | 'heic' | 'type' | 'size';

const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'];

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/tiff': 'tiff',
};

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** Image MIME type from the first bytes, 'heic' for HEIC/HEIF, null when unknown. */
export function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 4 && bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'image/png';
  if (ascii(bytes, 0, 4) === 'GIF8') return 'image/gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  ) {
    return 'image/tiff';
  }
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12).toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (HEIC_BRANDS.includes(brand)) return 'heic';
  }
  return null;
}

async function readHeader(file: Blob, length: number): Promise<Uint8Array> {
  const slice = file.slice(0, length);
  if (typeof slice.arrayBuffer === 'function') return new Uint8Array(await slice.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(slice);
  });
}

const looksHeic = (file: File) => /\.hei[cf]$/i.test(file.name) || /hei[cf]/i.test(file.type);

/**
 * Whether a picked file can be uploaded: size first (no read), then the first 16 bytes. JPEG,
 * PNG, WebP, GIF, AVIF and TIFF are fine; HEIC gets its own answer so the message can say how
 * to avoid it (iPhone: Settings → Camera → Most compatible).
 */
export async function checkPhoto(file: File, maxBytes: number = IMAGE_LIMITS.maxBytes): Promise<PhotoCheck> {
  if (file.size > maxBytes) return 'size';
  let sniffed: string | null = null;
  try {
    sniffed = sniffImageType(await readHeader(file, 16));
  } catch {
    sniffed = null;
  }
  if (sniffed === 'heic') return 'heic';
  if (sniffed) return 'ok';
  return looksHeic(file) ? 'heic' : 'type';
}

export type NormalizedImage = { ok: true; file: File } | { ok: false; error: Exclude<PhotoCheck, 'ok'> };

const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
const baseNameOf = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').trim();

/**
 * Makes a picked photo uploadable. An Android WebView can hand over a content-URI file with no
 * type and no extension: the real format is read from the bytes and the file rewrapped with a
 * proper type and name. Same checks as checkPhoto.
 */
export async function normalizeImageFile(file: File, maxBytes: number = IMAGE_LIMITS.maxBytes): Promise<NormalizedImage> {
  if (file.size > maxBytes) return { ok: false, error: 'size' };
  let sniffed: string | null;
  try {
    sniffed = sniffImageType(await readHeader(file, 16));
  } catch {
    sniffed = null;
  }
  if (sniffed === 'heic' || (!sniffed && looksHeic(file))) return { ok: false, error: 'heic' };
  if (!sniffed) return { ok: false, error: 'type' };
  const ext = EXTENSIONS[sniffed]!;
  if (file.type === sniffed && extensionOf(file.name)) return { ok: true, file };
  const name = `${baseNameOf(file.name) || 'photo'}.${ext}`;
  return { ok: true, file: new File([file], name, { type: sniffed }) };
}

/** `accept` of the file inputs (HEIC left out: we refuse it with a message). */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/tiff';

/** FormData with `files` under `field` (the browser sets the multipart Content-Type). */
export function photoForm(field: string, files: readonly File[]): FormData {
  const form = new FormData();
  for (const file of files) form.append(field, file, file.name);
  return form;
}

// ── Errors ─────────────────────────────────────────────────────────────────────

/** Keys under `images.errors` (messages/*.json). */
export type ImageErrorKey =
  | 'heic'
  | 'type'
  | 'tooLarge'
  | 'tooMany'
  | 'required'
  | 'invalid'
  | 'limitMeetup'
  | 'limitUser'
  | 'cancelled'
  | 'notAllowed'
  | 'notManager'
  | 'gone'
  | 'network'
  | 'generic';

export interface ImageError {
  key: ImageErrorKey;
  values: { max: number; mb: number };
}

const MAX_MB = Math.round(IMAGE_LIMITS.maxBytes / (1024 * 1024));

/** A local check's answer as a translatable error. */
export function photoCheckError(check: Exclude<PhotoCheck, 'ok'>): ImageError {
  const key: ImageErrorKey = check === 'size' ? 'tooLarge' : check;
  return { key, values: { max: IMAGE_LIMITS.perRequestMax, mb: MAX_MB } };
}

/**
 * A failed upload / delete as a translatable error: file codes (`details.code`:
 * required | too_many | too_large (413) | invalid_image | invalid_file) and reasons
 * (`details.reason`: image_limit { scope, max } | meetup_cancelled | not_allowed |
 * not_group_manager | image_not_found).
 */
export function imageUploadError(result: ApiResult<unknown>): ImageError {
  const values = { max: IMAGE_LIMITS.perRequestMax, mb: MAX_MB };
  if (result.ok) return { key: 'generic', values };
  const d = (result.details ?? {}) as { code?: unknown; reason?: unknown; scope?: unknown; max?: unknown };
  const max = typeof d.max === 'number' ? d.max : undefined;
  if (result.status === 413 || d.code === 'too_large') return { key: 'tooLarge', values };
  switch (d.code) {
    case 'too_many':
      return { key: 'tooMany', values };
    case 'required':
      return { key: 'required', values };
    case 'invalid_image':
    case 'invalid_file':
      return { key: 'invalid', values };
  }
  switch (d.reason) {
    case 'image_limit':
      return d.scope === 'user'
        ? { key: 'limitUser', values: { ...values, max: max ?? IMAGE_LIMITS.meetupPhotosPerUserMax } }
        : { key: 'limitMeetup', values: { ...values, max: max ?? IMAGE_LIMITS.meetupPhotosMax } };
    case 'meetup_cancelled':
      return { key: 'cancelled', values };
    case 'not_allowed':
      return { key: 'notAllowed', values };
    case 'not_group_manager':
      return { key: 'notManager', values };
    case 'image_not_found':
    case 'meetup_not_found':
    case 'group_not_found':
      return { key: 'gone', values };
  }
  if (result.status === 404) return { key: 'gone', values };
  if (result.status === 403) return { key: 'notAllowed', values };
  if (result.error === 'network' || result.status === 0) return { key: 'network', values };
  return { key: 'generic', values };
}
