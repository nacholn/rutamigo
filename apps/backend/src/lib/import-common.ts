import {
  ARTICLE_IMAGE_HOSTS,
  ARTICLE_IMPORT_LIMITS,
  DEMO_IMPORT_LIMITS,
  type DemoImportItemResult,
  type DemoImportPhoto,
  type ImageFolder,
} from '@rutamigo/config';
import { query } from './db';
import { deleteLocalImagesQuietly, processAndSaveImage } from './local-images';

/**
 * Pieces shared by the JSON imports of the admin panel (news, users, groups, routes): the photo
 * download (Wikimedia Commons only, against SSRF), the file envelope check and the report rows.
 */

/** `https://upload.wikimedia.org/…` only (no other host, port, credentials or scheme). */
export function isAllowedImageUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      (ARTICLE_IMAGE_HOSTS as readonly string[]).includes(url.hostname)
    );
  } catch {
    return false;
  }
}

/** Retries after a 429 from Commons (it rate-limits thumbnail bursts), and the longest wait (s). */
export const IMAGE_RETRY = { attempts: 3, maxWaitS: 10 } as const;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchImage(url: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(ARTICLE_IMPORT_LIMITS.imageTimeoutMs),
      headers: { 'User-Agent': 'Rutamigo/1.0 (https://rutamigo.com) data import', Accept: 'image/*' },
    });
    if (response.status !== 429 || attempt >= IMAGE_RETRY.attempts) return response;
    const retryAfter = Number(response.headers.get('retry-after'));
    const waitS = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, IMAGE_RETRY.maxWaitS) : 2 ** attempt;
    await response.body?.cancel().catch(() => undefined);
    await sleep(waitS * 1000);
  }
}

/** Downloads a photo: allowed host only, no redirects, time and size capped, 429 retried. */
export async function downloadImage(url: string): Promise<Buffer> {
  if (!isAllowedImageUrl(url)) throw new Error('Image host not allowed');
  const response = await fetchImage(url);
  if (!response.ok || !response.body) throw new Error(`Image download failed (${response.status})`);
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > ARTICLE_IMPORT_LIMITS.maxImageBytes) throw new Error('Image too large');

  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > ARTICLE_IMPORT_LIMITS.maxImageBytes) {
      await reader.cancel();
      throw new Error('Image too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Downloads `photo`, stores it under `folder/entityId` and hands the path base to `save`. On any
 * failure the files are removed and false is returned: the entity stays, without photo.
 */
export async function attachImportedImage(
  photo: DemoImportPhoto,
  folder: ImageFolder,
  entityId: string,
  save: (pathBase: string) => Promise<void>
): Promise<boolean> {
  let pathBase: string | null = null;
  try {
    pathBase = await processAndSaveImage(await downloadImage(photo.url), folder, entityId);
    await save(pathBase);
    return true;
  } catch (error) {
    console.error(`[Import] ${folder} photo error:`, error);
    if (pathBase) await deleteLocalImagesQuietly([pathBase]);
    return false;
  }
}

/** `{ url, credit }` of a file item, or the field that is wrong. Absent / null → null. */
export function parseImportPhoto(
  raw: unknown,
  field: string
): { ok: true; value: DemoImportPhoto | null } | { ok: false; field: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, field };
  const photo = raw as Record<string, unknown>;
  if (!isAllowedImageUrl(photo.url)) return { ok: false, field: `${field}.url` };
  const credit = typeof photo.credit === 'string' ? photo.credit.trim() : '';
  if (!credit || credit.length > DEMO_IMPORT_LIMITS.creditMax) return { ok: false, field: `${field}.credit` };
  return { ok: true, value: { url: photo.url, credit } };
}

export type EnvelopeCheck = { ok: true; items: unknown[] } | { ok: false; error: string; field: string };

/** `{ version: 1, items: [1..max] }`. */
export function checkEnvelope(body: Record<string, unknown>, max: number = DEMO_IMPORT_LIMITS.maxItems): EnvelopeCheck {
  if (body.version !== 1) return { ok: false, error: 'Unsupported file version', field: 'version' };
  if (!Array.isArray(body.items) || body.items.length === 0) return { ok: false, error: 'The file is empty', field: 'items' };
  if (body.items.length > max) return { ok: false, error: 'Too many items in one file', field: 'items' };
  return { ok: true, items: body.items };
}

/** The first key of `item` not in `allowed`, if any. */
export function unknownKey(item: Record<string, unknown>, allowed: readonly string[]): string | undefined {
  return Object.keys(item).find((key) => !allowed.includes(key));
}

export const isPlainObject = (raw: unknown): raw is Record<string, unknown> =>
  Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw);

export const invalidRow = (index: number, key: string, title: string, field: string): DemoImportItemResult => ({
  index,
  key,
  title,
  status: 'failed',
  reason: 'invalid',
  field,
});

/** A checked item ready to import, or the report row of an invalid one. */
export type Checked<T> = T | DemoImportItemResult;
export const isReportRow = <T>(item: Checked<T>): item is DemoImportItemResult =>
  typeof (item as DemoImportItemResult).status === 'string';

/** user_id of each active profile among `emails` (lower-case), keyed by email. */
export async function activeUserIdsByEmail(emails: string[]): Promise<Map<string, string>> {
  if (emails.length === 0) return new Map();
  const result = await query<{ email: string; user_id: string }>(
    `/* import:users-by-email */ SELECT LOWER(email) AS email, user_id FROM profiles
     WHERE LOWER(email) = ANY($1::text[]) AND is_active AND deleted_at IS NULL`,
    [emails]
  );
  return new Map(result.rows.map((r) => [r.email, r.user_id]));
}

/** id of each active group among `slugs`, keyed by slug. */
export async function groupIdsBySlug(slugs: string[]): Promise<Map<string, string>> {
  if (slugs.length === 0) return new Map();
  const result = await query<{ id: string; slug: string }>(
    '/* import:groups-by-slug */ SELECT id, slug FROM groups WHERE slug = ANY($1::text[]) AND is_active',
    [slugs]
  );
  return new Map(result.rows.map((r) => [r.slug, r.id]));
}
