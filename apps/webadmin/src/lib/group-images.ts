import { ACCEPTED_IMAGE_MIME_TYPES, IMAGE_LIMITS } from '@rutamigo/config';

/**
 * Client checks and Spanish messages for group image uploads (main image and gallery).
 * The backend checks everything again (size first, then the real format with sharp); these only
 * save a pointless upload. See docs/features/FEATURE_IMAGES.md.
 */

export const MAX_IMAGE_MB = Math.round(IMAGE_LIMITS.maxBytes / (1024 * 1024));

/** `accept` attribute of the file inputs. */
export const IMAGE_ACCEPT = ACCEPTED_IMAGE_MIME_TYPES.join(',');

/** Extensions accepted when the browser gives no MIME type (some HEIC files on desktop). */
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'tif', 'tiff', 'heic', 'heif'];

export const INVALID_IMAGE_MESSAGE = 'No es una imagen válida (JPEG, PNG, WebP, GIF, AVIF, TIFF o HEIC).';
export const TOO_LARGE_MESSAGE = `Pesa más de ${MAX_IMAGE_MB} MB.`;

function isAcceptedType(file: File): boolean {
  if (file.type) return (ACCEPTED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type.toLowerCase());
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return file.name.includes('.') && IMAGE_EXTENSIONS.includes(ext);
}

/** Why this file cannot be uploaded (Spanish), or null when it passes the client checks. */
export function imageFileError(file: File): string | null {
  if (!isAcceptedType(file)) return INVALID_IMAGE_MESSAGE;
  if (file.size > IMAGE_LIMITS.maxBytes) return TOO_LARGE_MESSAGE;
  if (file.size === 0) return 'El archivo está vacío.';
  return null;
}

/**
 * Splits a gallery selection into the files to upload (valid ones, at most `slots`) and the
 * messages for the rest. `slots` = min(remaining in the gallery, photos per request) minus the
 * ones already selected.
 */
export function pickGalleryFiles(files: File[], slots: number): { accepted: File[]; errors: string[] } {
  const accepted: File[] = [];
  const errors: string[] = [];
  let skipped = 0;
  for (const file of files) {
    const error = imageFileError(file);
    if (error) errors.push(`«${file.name}»: ${error}`);
    else if (accepted.length < slots) accepted.push(file);
    else skipped += 1;
  }
  if (skipped > 0) {
    errors.push(
      slots <= 0
        ? 'No caben más fotos en esta subida.'
        : `Solo se han añadido ${slots} ${slots === 1 ? 'foto' : 'fotos'}: ${skipped} no ${skipped === 1 ? 'cabe' : 'caben'}.`
    );
  }
  return { accepted, errors };
}

/** Photos the next gallery upload may carry. */
export function gallerySlots(count: number, max: number): number {
  return Math.max(0, Math.min(max - count, IMAGE_LIMITS.perRequestMax));
}

/** Spanish message for a failed image request (`details`: `{ field, code }` or `{ reason, … }`). */
export function imageErrorMessage(status: number, details: unknown, fallback: string): string {
  const d = (details && typeof details === 'object' ? details : {}) as {
    code?: unknown;
    reason?: unknown;
    max?: unknown;
    remaining?: unknown;
  };
  if (d.reason === 'image_limit') {
    const max = typeof d.max === 'number' ? d.max : IMAGE_LIMITS.groupGalleryMax;
    const remaining = typeof d.remaining === 'number' ? d.remaining : 0;
    return remaining <= 0
      ? `La galería está llena (máximo ${max} fotos). Borra alguna para subir más.`
      : `Solo ${remaining === 1 ? 'cabe 1 foto más' : `caben ${remaining} fotos más`} en la galería (máximo ${max}).`;
  }
  if (d.reason === 'group_not_found') return 'Este grupo ya no existe.';
  if (d.reason === 'image_not_found') return 'Esa foto ya no existe.';
  if (status === 413 || d.code === 'too_large') return `Alguna imagen pesa más de ${MAX_IMAGE_MB} MB.`;
  switch (d.code) {
    case 'invalid_image':
    case 'invalid_file':
      return `El servidor no reconoce la imagen. ${INVALID_IMAGE_MESSAGE}`;
    case 'too_many':
      return `Como mucho ${IMAGE_LIMITS.perRequestMax} fotos por subida.`;
    case 'required':
      return 'Elige una imagen.';
  }
  return fallback;
}

/** multipart body with every file under `field` (no Content-Type: the browser sets the boundary). */
export function imagesForm(field: 'image' | 'photos', files: File[]): FormData {
  const form = new FormData();
  for (const file of files) form.append(field, file);
  return form;
}
