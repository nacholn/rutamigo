import {
  ARTICLE_IMAGE_HOSTS,
  ARTICLE_IMPORT_LIMITS,
  ARTICLE_LIMITS,
  DEFAULT_LOCALE,
  type ArticleImportItemResult,
  type ArticleImportResult,
} from '@rutamigo/config';
import { isUniqueViolation } from './article-api';
import { addArticleImage, canPublish, insertArticle, parseArticleInput, saveArticle, type ParsedArticle } from './articles';
import { query, withTransaction } from './db';
import { deleteLocalImagesQuietly, processAndSaveImage } from './local-images';

/**
 * Import of news from a JSON file in the admin panel (POST /api/webadmin/articles/import): each
 * item is created as its own article, in its own transaction, so one bad item never blocks the
 * rest; an item whose slug already exists is skipped, so the same file can be imported twice.
 * The cover photo is downloaded by the server, but only from ARTICLE_IMAGE_HOSTS.
 */

/** Keys an import item may carry (the editor's fields plus `cover`). */
const ITEM_FIELDS = [
  'type',
  'status',
  'publishedAt',
  'showInPrivate',
  'category',
  'sports',
  'coverCredit',
  'translations',
  'cover',
] as const;

export interface PreparedItem {
  index: number;
  key: string;
  title: string;
  value: ParsedArticle;
  cover: { url: string; credit: string } | null;
}

export type BundleCheck =
  | { ok: true; items: (PreparedItem | ArticleImportItemResult)[] }
  | { ok: false; error: string; field: string };

const isPrepared = (item: PreparedItem | ArticleImportItemResult): item is PreparedItem => 'value' in item;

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

const invalid = (index: number, key: string, title: string, field: string): ArticleImportItemResult => ({
  index,
  key,
  title,
  status: 'failed',
  reason: 'invalid',
  field,
});

/** Spanish title/slug of a raw item for the report, before it is validated. */
function rawLabel(raw: unknown): { key: string; title: string } {
  const translations = (raw as { translations?: unknown })?.translations;
  const list = Array.isArray(translations) ? (translations as Record<string, unknown>[]) : [];
  const first = list.find((t) => t?.locale === DEFAULT_LOCALE) ?? list[0];
  return {
    key: typeof first?.slug === 'string' ? first.slug : '',
    title: typeof first?.title === 'string' ? first.title : '',
  };
}

/** Validates the file shape and every item; invalid items become `failed` rows of the report. */
export function checkBundle(body: Record<string, unknown>): BundleCheck {
  if (body.version !== 1) return { ok: false, error: 'Unsupported file version', field: 'version' };
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return { ok: false, error: 'The file has no articles', field: 'items' };
  }
  if (body.items.length > ARTICLE_IMPORT_LIMITS.maxItems) {
    return { ok: false, error: 'Too many articles in one file', field: 'items' };
  }

  const seen = new Set<string>();
  const items = body.items.map((raw, index): PreparedItem | ArticleImportItemResult => {
    const label = rawLabel(raw);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid(index, label.key, label.title, 'item');
    const item = raw as Record<string, unknown>;
    const extra = Object.keys(item).find((key) => !(ITEM_FIELDS as readonly string[]).includes(key));
    if (extra) return invalid(index, label.key, label.title, extra);

    let cover: PreparedItem['cover'] = null;
    if (item.cover !== undefined && item.cover !== null) {
      const c = item.cover as Record<string, unknown>;
      if (typeof c !== 'object' || !isAllowedImageUrl(c.url)) return invalid(index, label.key, label.title, 'cover.url');
      const credit = typeof c.credit === 'string' ? c.credit.trim() : '';
      if (!credit || credit.length > ARTICLE_LIMITS.coverCreditMax) {
        return invalid(index, label.key, label.title, 'cover.credit');
      }
      cover = { url: c.url, credit };
    }

    const { cover: _cover, ...fields } = item;
    void _cover;
    const parsed = parseArticleInput({ type: 'news', ...fields, ...(cover ? { coverCredit: cover.credit } : {}) }, true);
    if (!parsed.ok) return invalid(index, label.key, label.title, parsed.field);
    const value = parsed.value;
    if (!value.translations.length) return invalid(index, label.key, label.title, 'translations');
    if (value.status === 'published' && !canPublish(value.translations)) {
      return invalid(index, label.key, label.title, 'status');
    }
    const main = value.translations.find((t) => t.locale === DEFAULT_LOCALE) ?? value.translations[0];
    // Two items of the same file with one URL: the second could never be created.
    for (const t of value.translations) {
      const slugKey = `${t.locale}:${t.slug}`;
      if (seen.has(slugKey)) return invalid(index, main.slug, main.title, 'slug');
      seen.add(slugKey);
    }
    return { index, key: main.slug, title: main.title, value, cover };
  });
  return { ok: true, items };
}

/** True when any translation's slug is already used in its language. */
async function slugsTaken(item: PreparedItem): Promise<boolean> {
  const result = await query(
    `SELECT 1 FROM article_translations
     WHERE (locale, slug) IN (SELECT * FROM unnest($1::text[], $2::text[]))
     LIMIT 1`,
    [item.value.translations.map((t) => t.locale), item.value.translations.map((t) => t.slug)]
  );
  return Boolean(result.rowCount);
}

/** Downloads a cover photo: allowed host only, no redirects, time and size capped. */
export async function downloadImage(url: string): Promise<Buffer> {
  if (!isAllowedImageUrl(url)) throw new Error('Image host not allowed');
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(ARTICLE_IMPORT_LIMITS.imageTimeoutMs),
    headers: { 'User-Agent': 'Rutamigo/1.0 (https://rutamigo.com) news import', Accept: 'image/*' },
  });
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

/** Puts the downloaded photo as cover; on any failure the draft stays, without cover or credit. */
async function attachCover(id: string, cover: { url: string }): Promise<boolean> {
  let pathBase: string | null = null;
  try {
    pathBase = await processAndSaveImage(await downloadImage(cover.url), 'articles', id);
    await addArticleImage(id, pathBase, true);
    return true;
  } catch (error) {
    console.error('[ArticleImport] cover error:', error);
    if (pathBase) await deleteLocalImagesQuietly([pathBase]);
    await query('UPDATE articles SET cover_credit = NULL WHERE id = $1', [id]);
    return false;
  }
}

/**
 * Runs a checked bundle. `dryRun` only reports (`valid` / `skipped` / `failed`); otherwise the
 * items are created one after another (the photo downloads are not parallel on purpose).
 */
export async function importArticleBundle(
  check: Extract<BundleCheck, { ok: true }>,
  options: { dryRun: boolean; authorProfileId: string | null }
): Promise<ArticleImportResult> {
  const results: ArticleImportItemResult[] = [];
  for (const item of check.items) {
    if (!isPrepared(item)) {
      results.push(item);
      continue;
    }
    const row = { index: item.index, key: item.key, title: item.title };
    try {
      if (await slugsTaken(item)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      if (options.dryRun) {
        results.push({ ...row, status: 'valid' });
        continue;
      }
      const id = await withTransaction(async (db) => {
        const newId = await insertArticle(db, options.authorProfileId, item.value.type ?? 'news');
        await saveArticle(db, newId, item.value);
        return newId;
      });
      const withCover = item.cover ? await attachCover(id, item.cover) : true;
      results.push({ ...row, status: 'created', id, ...(withCover ? {} : { reason: 'image' as const }) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      console.error('[ArticleImport] item error:', error);
      results.push({ ...row, status: 'failed', reason: 'error' });
    }
  }
  return { dryRun: options.dryRun, items: results };
}
