import {
  ARTICLE_LIMITS,
  DEFAULT_LOCALE,
  isArticleCategory,
  isArticleLocale,
  isArticleSlug,
  isReservedArticleSlug,
  isArticleStatus,
  isArticleType,
  isSportSlug,
  readingMinutes,
  slugify,
  type AdminArticleDetail,
  type AdminArticleSummary,
  type AdminArticleTranslation,
  type ArticleAlternates,
  type ArticleCategory,
  type ArticleDetail,
  type ArticleLookup,
  type ArticleSitemapEntry,
  type ArticleStatus,
  type ArticleSummary,
  type ArticleType,
  type ArticleLocale,
  type SportSlug,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { renderMarkdown } from './markdown';

/** One-line plain text: tags and control characters removed, whitespace collapsed, trimmed. */
const sanitizePlainText = (value: string) =>
  value
    .replace(/<[^>]*>/g, '')
    // eslint-disable-next-line no-control-regex -- stripping control characters on purpose
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** First key of `obj` not in `allowed`, or null. */
function onlyKeys(obj: Record<string, unknown>, allowed: readonly string[]): string | null {
  return Object.keys(obj).find((key) => !allowed.includes(key)) ?? null;
}

/**
 * Articles (news): validation of the webadmin input and every SQL query, shared by
 * the public, private and webadmin routes. An article is public when `status = 'published'` and
 * `published_at <= NOW()` (a future date schedules it), in the locales it has a translation for.
 */

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();
const toIsoOrNull = (value: Date | string | null): string | null =>
  value === null || value === undefined ? null : toIso(value);

/** Public condition on the `a` alias. */
const PUBLISHED = `a.status = 'published' AND a.published_at <= NOW()`;

/** Sports of article `a`, sorted ('{}' = general). */
const SPORTS_SQL = `COALESCE((SELECT array_agg(s.sport ORDER BY s.sport) FROM article_sports s
                              WHERE s.article_id = a.id), '{}')`;

const toSports = (value: string[] | null): SportSlug[] => (value ?? []).filter(isSportSlug);
const toCategory = (value: string): ArticleCategory =>
  isArticleCategory(value) ? value : 'general';

/**
 * Articles about the sport in `param`, plus the general ones (no sport): someone filtering by
 * running still sees the news for everyone.
 */
const aboutSportSql = (param: string) => `(EXISTS (SELECT 1 FROM article_sports s
                 WHERE s.article_id = a.id AND s.sport = ${param})
       OR NOT EXISTS (SELECT 1 FROM article_sports s WHERE s.article_id = a.id))`;

// ---------------------------------------------------------------------------------------------
// Parsing (webadmin)
// ---------------------------------------------------------------------------------------------

export interface ParsedTranslation {
  locale: ArticleLocale;
  slug: string;
  title: string;
  excerpt: string;
  bodyMd: string;
  metaTitle: string | null;
  metaDescription: string | null;
  coverAlt: string | null;
}

export interface ParsedArticle {
  type?: ArticleType;
  status?: ArticleStatus;
  /** undefined = unchanged, null = clear (now when publishing). */
  publishedAt?: string | null;
  showInPrivate?: boolean;
  category?: ArticleCategory;
  /** undefined = unchanged; [] = general (every sport). */
  sports?: SportSlug[];
  /** undefined = unchanged, null = clear. */
  coverCredit?: string | null;
  translations: ParsedTranslation[];
  removeLocales: ArticleLocale[];
}

export type ParseArticleResult =
  { ok: true; value: ParsedArticle } | { ok: false; error: string; field: string };

const bad = (field: string, error: string): ParseArticleResult => ({ ok: false, error, field });

/** Optional plain-text field: '' → null, too long → error. */
function optionalText(value: unknown, max: number): string | null | false {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return false;
  const text = sanitizePlainText(value);
  if (text.length > max) return false;
  return text || null;
}

/** Keys the article editor sends per language; anything else is rejected. */
const TRANSLATION_FIELDS = [
  'locale',
  'slug',
  'title',
  'excerpt',
  'bodyMd',
  'metaTitle',
  'metaDescription',
  'coverAlt',
] as const;

function parseTranslation(raw: unknown, index: number): ParsedTranslation | ParseArticleResult {
  const at = (field: string) => `translations.${index}.${field}`;
  if (!raw || typeof raw !== 'object') return bad(`translations.${index}`, 'Invalid translation');
  const t = raw as Record<string, unknown>;
  const extra = onlyKeys(t, TRANSLATION_FIELDS);
  if (extra) return bad(at(extra), 'Unknown field');

  if (!isArticleLocale(t.locale)) return bad(at('locale'), 'Unknown language');
  const title = typeof t.title === 'string' ? sanitizePlainText(t.title) : '';
  if (!title) return bad(at('title'), 'Write a title');
  if (title.length > ARTICLE_LIMITS.titleMax) return bad(at('title'), 'Title too long');

  const slugInput = typeof t.slug === 'string' ? t.slug.trim().toLowerCase() : '';
  const slug = slugInput ? slugify(slugInput) : slugify(title);
  if (!isArticleSlug(slug)) return bad(at('slug'), 'Invalid URL');
  if (isReservedArticleSlug(slug)) return bad(at('slug'), 'That URL is reserved for a news section');

  const excerpt = optionalText(t.excerpt, ARTICLE_LIMITS.excerptMax);
  if (excerpt === false) return bad(at('excerpt'), 'Summary too long');
  if (t.bodyMd !== undefined && typeof t.bodyMd !== 'string') {
    return bad(at('bodyMd'), 'Invalid text');
  }
  const bodyMd = typeof t.bodyMd === 'string' ? t.bodyMd.replace(/\r\n?/g, '\n').trim() : '';
  if (bodyMd.length > ARTICLE_LIMITS.bodyMax) return bad(at('bodyMd'), 'Text too long');
  const metaTitle = optionalText(t.metaTitle, ARTICLE_LIMITS.metaTitleMax);
  if (metaTitle === false) return bad(at('metaTitle'), 'SEO title too long');
  const metaDescription = optionalText(t.metaDescription, ARTICLE_LIMITS.metaDescriptionMax);
  if (metaDescription === false) return bad(at('metaDescription'), 'SEO description too long');
  const coverAlt = optionalText(t.coverAlt, ARTICLE_LIMITS.coverAltMax);
  if (coverAlt === false) return bad(at('coverAlt'), 'Image description too long');

  return {
    locale: t.locale,
    slug,
    title,
    excerpt: excerpt ?? '',
    bodyMd,
    metaTitle,
    metaDescription,
    coverAlt,
  };
}

/** POST (`creating`: type required) and PATCH bodies of /api/webadmin/articles. */
export function parseArticleInput(
  body: Record<string, unknown>,
  creating: boolean
): ParseArticleResult {
  const value: ParsedArticle = { translations: [], removeLocales: [] };

  if (body.type !== undefined || creating) {
    if (!isArticleType(body.type)) return bad('type', 'Invalid type');
    value.type = body.type;
  }
  if (body.status !== undefined) {
    if (!isArticleStatus(body.status)) return bad('status', 'Invalid status');
    value.status = body.status;
  }
  if (body.publishedAt !== undefined) {
    if (body.publishedAt === null || body.publishedAt === '') value.publishedAt = null;
    else if (typeof body.publishedAt === 'string' && !Number.isNaN(Date.parse(body.publishedAt))) {
      value.publishedAt = new Date(body.publishedAt).toISOString();
    } else return bad('publishedAt', 'Invalid date');
  }
  if (body.showInPrivate !== undefined) {
    if (typeof body.showInPrivate !== 'boolean')
      return bad('showInPrivate', 'Must be true or false');
    value.showInPrivate = body.showInPrivate;
  }
  if (body.category !== undefined) {
    if (!isArticleCategory(body.category)) return bad('category', 'Invalid category');
    value.category = body.category;
  }
  if (body.sports !== undefined) {
    if (!Array.isArray(body.sports) || !body.sports.every(isSportSlug)) {
      return bad('sports', 'Unknown sport');
    }
    if (new Set(body.sports).size !== body.sports.length) return bad('sports', 'Sport repeated');
    value.sports = body.sports;
  }
  if (body.coverCredit !== undefined) {
    const credit = optionalText(body.coverCredit, ARTICLE_LIMITS.coverCreditMax);
    if (credit === false) return bad('coverCredit', 'Photo credit too long');
    value.coverCredit = credit;
  }
  if (body.translations !== undefined) {
    if (!Array.isArray(body.translations)) return bad('translations', 'Invalid translations');
    for (const [index, raw] of body.translations.entries()) {
      const parsed = parseTranslation(raw, index);
      if ('ok' in parsed) return parsed;
      if (value.translations.some((t) => t.locale === parsed.locale)) {
        return bad(`translations.${index}.locale`, 'Language repeated');
      }
      value.translations.push(parsed);
    }
  }
  if (body.removeLocales !== undefined) {
    if (!Array.isArray(body.removeLocales) || !body.removeLocales.every(isArticleLocale)) {
      return bad('removeLocales', 'Unknown language');
    }
    value.removeLocales = body.removeLocales;
  }
  if (value.removeLocales.some((l) => value.translations.some((t) => t.locale === l))) {
    return bad('removeLocales', 'Cannot edit and remove the same language');
  }
  return { ok: true, value };
}

/** A published article needs at least one translation with a title and some text. */
export function canPublish(translations: Pick<AdminArticleTranslation, 'title' | 'bodyMd'>[]) {
  return translations.some((t) => t.title.trim() && t.bodyMd.trim());
}

// ---------------------------------------------------------------------------------------------
// Writing (webadmin)
// ---------------------------------------------------------------------------------------------

/** Creates the article row (translations go through `saveArticle`). Returns its id. */
export async function insertArticle(
  db: Queryable,
  authorProfileId: string | null,
  type: ArticleType
): Promise<string> {
  const result = await db.query<{ id: string }>(
    'INSERT INTO articles (type, author_profile_id) VALUES ($1, $2) RETURNING id',
    [type, authorProfileId]
  );
  return result.rows[0].id;
}

/**
 * Applies a parsed edit inside a transaction:
 * - article fields (publishing with no date sets it to now);
 * - each given translation is inserted or replaced, with its body re-rendered. When the
 *   article is published and a slug changes, the old one is kept as a 308 redirect;
 * - `removeLocales` are deleted.
 * A slug taken by another article raises the unique violation (23505) to the caller.
 */
export async function saveArticle(db: Queryable, id: string, input: ParsedArticle): Promise<void> {
  const current = await db.query<{ status: ArticleStatus }>(
    'SELECT status FROM articles WHERE id = $1 FOR UPDATE',
    [id]
  );
  if (!current.rows[0]) throw new Error('Article not found');
  const status = input.status ?? current.rows[0].status;

  await db.query(
    `UPDATE articles SET
       type = COALESCE($2, type),
       status = $3,
       show_in_private = COALESCE($4, show_in_private),
       published_at = CASE
         WHEN $5::boolean THEN $6::timestamptz
         ELSE published_at
       END,
       category = COALESCE($7, category),
       cover_credit = CASE WHEN $8::boolean THEN $9 ELSE cover_credit END
     WHERE id = $1`,
    [
      id,
      input.type ?? null,
      status,
      input.showInPrivate ?? null,
      input.publishedAt !== undefined,
      input.publishedAt ?? null,
      input.category ?? null,
      input.coverCredit !== undefined,
      input.coverCredit ?? null,
    ]
  );
  if (input.sports !== undefined) {
    await db.query('DELETE FROM article_sports WHERE article_id = $1', [id]);
    if (input.sports.length) {
      await db.query(
        'INSERT INTO article_sports (article_id, sport) SELECT $1, unnest($2::text[])',
        [id, input.sports]
      );
    }
  }
  if (status === 'published') {
    await db.query(
      'UPDATE articles SET published_at = NOW() WHERE id = $1 AND published_at IS NULL',
      [id]
    );
  }

  for (const t of input.translations) {
    const previous = await db.query<{ slug: string }>(
      'SELECT slug FROM article_translations WHERE article_id = $1 AND locale = $2',
      [id, t.locale]
    );
    const oldSlug = previous.rows[0]?.slug;
    // The new slug may be an old one of any article: it belongs to this article from now on.
    await db.query('DELETE FROM article_slug_redirects WHERE locale = $1 AND old_slug = $2', [
      t.locale,
      t.slug,
    ]);
    if (oldSlug && oldSlug !== t.slug && status === 'published') {
      await db.query(
        `INSERT INTO article_slug_redirects (locale, old_slug, article_id) VALUES ($1, $2, $3)
         ON CONFLICT (locale, old_slug) DO UPDATE SET article_id = EXCLUDED.article_id`,
        [t.locale, oldSlug, id]
      );
    }
    await db.query(
      `INSERT INTO article_translations
         (article_id, locale, slug, title, excerpt, body_md, body_html, meta_title,
          meta_description, cover_alt)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (article_id, locale) DO UPDATE SET
         slug = EXCLUDED.slug, title = EXCLUDED.title, excerpt = EXCLUDED.excerpt,
         body_md = EXCLUDED.body_md, body_html = EXCLUDED.body_html,
         meta_title = EXCLUDED.meta_title, meta_description = EXCLUDED.meta_description,
         cover_alt = EXCLUDED.cover_alt`,
      [
        id,
        t.locale,
        t.slug,
        t.title,
        t.excerpt,
        t.bodyMd,
        renderMarkdown(t.bodyMd),
        t.metaTitle,
        t.metaDescription,
        t.coverAlt,
      ]
    );
  }
  if (input.removeLocales.length) {
    await db.query(
      'DELETE FROM article_translations WHERE article_id = $1 AND locale = ANY($2::text[])',
      [id, input.removeLocales]
    );
  }
  // Touch the article so lists and the sitemap see the change.
  await db.query('UPDATE articles SET updated_at = NOW() WHERE id = $1', [id]);
}

/** Deletes the article; returns the image path bases whose files the caller removes. */
export async function deleteArticle(id: string): Promise<string[] | null> {
  const images = await query<{ image_path_base: string }>(
    'SELECT image_path_base FROM article_images WHERE article_id = $1',
    [id]
  );
  const removed = await query('DELETE FROM articles WHERE id = $1', [id]);
  if (!removed.rowCount) return null;
  return images.rows.map((r) => r.image_path_base);
}

export async function articleExists(id: string): Promise<boolean> {
  const result = await query('SELECT 1 FROM articles WHERE id = $1', [id]);
  return Boolean(result.rowCount);
}

/** Records an uploaded image; `asCover` also makes it the cover. */
export async function addArticleImage(
  id: string,
  pathBase: string,
  asCover: boolean
): Promise<void> {
  await query('INSERT INTO article_images (article_id, image_path_base) VALUES ($1, $2)', [
    id,
    pathBase,
  ]);
  if (asCover) {
    await query('UPDATE articles SET cover_image_path_base = $2 WHERE id = $1', [id, pathBase]);
  }
}

/** Removes one image of the article (and the cover if it was it). False if it is not its. */
export async function removeArticleImage(id: string, pathBase: string): Promise<boolean> {
  const removed = await query(
    'DELETE FROM article_images WHERE article_id = $1 AND image_path_base = $2',
    [id, pathBase]
  );
  if (!removed.rowCount) return false;
  await query(
    'UPDATE articles SET cover_image_path_base = NULL WHERE id = $1 AND cover_image_path_base = $2',
    [id, pathBase]
  );
  return true;
}

/** Sets an already uploaded image as cover, or clears it (null). False if it is not its. */
export async function setArticleCover(id: string, pathBase: string | null): Promise<boolean> {
  if (pathBase !== null) {
    const owned = await query(
      'SELECT 1 FROM article_images WHERE article_id = $1 AND image_path_base = $2',
      [id, pathBase]
    );
    if (!owned.rowCount) return false;
  }
  await query('UPDATE articles SET cover_image_path_base = $2 WHERE id = $1', [id, pathBase]);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Reading (webadmin)
// ---------------------------------------------------------------------------------------------

interface AdminRow {
  id: string;
  type: ArticleType;
  status: ArticleStatus;
  published_at: Date | string | null;
  title: string | null;
  locales: string[] | null;
  updated_at: Date | string;
  category: string;
  sports: string[] | null;
}

const ADMIN_SELECT = `
  SELECT a.id, a.type, a.status, a.published_at, a.updated_at, a.category,
         ${SPORTS_SQL} AS sports,
         (SELECT t.title FROM article_translations t WHERE t.article_id = a.id
          ORDER BY (t.locale = '${DEFAULT_LOCALE}') DESC, t.locale LIMIT 1) AS title,
         (SELECT array_agg(t.locale ORDER BY t.locale) FROM article_translations t
          WHERE t.article_id = a.id) AS locales
  FROM articles a`;

function toAdminSummary(row: AdminRow): AdminArticleSummary {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    publishedAt: toIsoOrNull(row.published_at),
    title: row.title ?? '',
    locales: (row.locales ?? []).filter(isArticleLocale),
    updatedAt: toIso(row.updated_at),
    category: toCategory(row.category),
    sports: toSports(row.sports),
  };
}

export interface AdminArticleFilters {
  type?: ArticleType | null;
  status?: ArticleStatus | null;
  category?: ArticleCategory | null;
  /** Only the ones tagged with this sport (general ones are not "about" it here). */
  sport?: SportSlug | null;
  search?: string | null;
  limit: number;
  offset: number;
}

export async function listAdminArticles(
  filters: AdminArticleFilters
): Promise<{ items: AdminArticleSummary[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filters.type) {
    params.push(filters.type);
    where.push(`a.type = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`a.status = $${params.length}`);
  }
  if (filters.category) {
    params.push(filters.category);
    where.push(`a.category = $${params.length}`);
  }
  if (filters.sport) {
    params.push(filters.sport);
    where.push(
      `EXISTS (SELECT 1 FROM article_sports s WHERE s.article_id = a.id AND s.sport = $${params.length})`
    );
  }
  if (filters.search) {
    params.push(`%${filters.search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    where.push(
      `EXISTS (SELECT 1 FROM article_translations t WHERE t.article_id = a.id
               AND (t.title ILIKE $${params.length} OR t.slug ILIKE $${params.length}))`
    );
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    query<AdminRow>(
      `${ADMIN_SELECT} ${clause}
       ORDER BY a.updated_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, filters.offset]
    ),
    query<{ total: string }>(`SELECT COUNT(*) AS total FROM articles a ${clause}`, params),
  ]);
  return { items: rows.rows.map(toAdminSummary), total: Number(count.rows[0]?.total ?? 0) };
}

export async function getAdminArticle(id: string): Promise<AdminArticleDetail | null> {
  const result = await query<{
    id: string;
    type: ArticleType;
    status: ArticleStatus;
    published_at: Date | string | null;
    cover_image_path_base: string | null;
    cover_credit: string | null;
    show_in_private: boolean;
    category: string;
    sports: string[] | null;
  }>(
    `SELECT a.id, a.type, a.status, a.published_at, a.cover_image_path_base, a.cover_credit,
            a.show_in_private, a.category, ${SPORTS_SQL} AS sports
     FROM articles a WHERE a.id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) return null;
  const [translations, images] = await Promise.all([
    query<{
      locale: string;
      slug: string;
      title: string;
      excerpt: string;
      body_md: string;
      meta_title: string | null;
      meta_description: string | null;
      cover_alt: string | null;
    }>(
      `SELECT locale, slug, title, excerpt, body_md, meta_title, meta_description, cover_alt
       FROM article_translations WHERE article_id = $1 ORDER BY locale`,
      [id]
    ),
    query<{ image_path_base: string }>(
      'SELECT image_path_base FROM article_images WHERE article_id = $1 ORDER BY created_at DESC',
      [id]
    ),
  ]);
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    publishedAt: toIsoOrNull(row.published_at),
    coverImage: row.cover_image_path_base,
    coverCredit: row.cover_credit,
    showInPrivate: row.show_in_private,
    category: toCategory(row.category),
    sports: toSports(row.sports),
    translations: translations.rows
      .filter((t) => isArticleLocale(t.locale))
      .map((t) => ({
        locale: t.locale as ArticleLocale,
        slug: t.slug,
        title: t.title,
        excerpt: t.excerpt,
        bodyMd: t.body_md,
        metaTitle: t.meta_title,
        metaDescription: t.meta_description,
        coverAlt: t.cover_alt,
      })),
    images: images.rows.map((r) => r.image_path_base),
  };
}

// ---------------------------------------------------------------------------------------------
// Reading (public and private)
// ---------------------------------------------------------------------------------------------

interface PublicRow {
  id: string;
  type: ArticleType;
  locale: ArticleLocale;
  slug: string;
  title: string;
  excerpt: string;
  body_md: string;
  cover_image_path_base: string | null;
  cover_alt: string | null;
  published_at: Date | string;
  category: string;
  sports: string[] | null;
}

const PUBLIC_COLUMNS = `a.id, a.type, t.locale, t.slug, t.title, t.excerpt, t.body_md,
         a.cover_image_path_base, t.cover_alt, a.published_at, a.category,
         ${SPORTS_SQL} AS sports`;

const PUBLIC_SELECT = `
  SELECT ${PUBLIC_COLUMNS}
  FROM articles a
  JOIN article_translations t ON t.article_id = a.id`;

function toSummary(row: PublicRow): ArticleSummary {
  return {
    id: row.id,
    type: row.type,
    locale: row.locale,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    coverImage: row.cover_image_path_base,
    coverAlt: row.cover_alt,
    publishedAt: toIso(row.published_at),
    readingMinutes: readingMinutes(row.body_md),
    category: toCategory(row.category),
    sports: toSports(row.sports),
  };
}

export interface PublicArticleFilters {
  locale: ArticleLocale;
  type?: ArticleType | null;
  /** Only the ones marked to show in the private area. */
  privateOnly?: boolean;
  category?: ArticleCategory | null;
  /** About this sport, plus the general ones. */
  sport?: SportSlug | null;
  /**
   * «Novedades» of this user: about one of the sports in their profile, plus the general ones
   * (everything while the profile has no sports).
   */
  forUserId?: string | null;
  limit: number;
  offset: number;
}

/** Published articles in a locale, newest first. */
export async function listPublishedArticles(
  filters: PublicArticleFilters
): Promise<{ items: ArticleSummary[]; total: number }> {
  const params: unknown[] = [filters.locale];
  const where = [PUBLISHED, 't.locale = $1'];
  if (filters.type) {
    params.push(filters.type);
    where.push(`a.type = $${params.length}`);
  }
  if (filters.privateOnly) where.push('a.show_in_private');
  if (filters.category) {
    params.push(filters.category);
    where.push(`a.category = $${params.length}`);
  }
  if (filters.sport) {
    params.push(filters.sport);
    where.push(aboutSportSql(`$${params.length}`));
  }
  if (filters.forUserId) {
    params.push(filters.forUserId);
    const user = `$${params.length}::uuid`;
    where.push(`(NOT EXISTS (SELECT 1 FROM article_sports s WHERE s.article_id = a.id)
       OR NOT EXISTS (SELECT 1 FROM profile_sports ps WHERE ps.user_id = ${user})
       OR EXISTS (SELECT 1 FROM article_sports s
                  JOIN profile_sports ps ON ps.sport = s.sport AND ps.user_id = ${user}
                  WHERE s.article_id = a.id))`);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const [rows, count] = await Promise.all([
    query<PublicRow>(
      `${PUBLIC_SELECT} ${clause}
       ORDER BY a.published_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, filters.offset]
    ),
    query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM articles a
       JOIN article_translations t ON t.article_id = a.id ${clause}`,
      params
    ),
  ]);
  return { items: rows.rows.map(toSummary), total: Number(count.rows[0]?.total ?? 0) };
}

const ALTERNATES_SQL = `(SELECT json_object_agg(x.locale, x.slug) FROM article_translations x
                         WHERE x.article_id = a.id)`;

const toAlternates = (value: Record<string, string> | null): ArticleAlternates =>
  Object.fromEntries(
    Object.entries(value ?? {}).filter(([locale]) => isArticleLocale(locale))
  ) as ArticleAlternates;

/**
 * One published article by locale and slug. An old slug answers `redirect` with the current
 * one; anything not published (or unknown) is null.
 */
export async function findPublishedArticle(
  locale: ArticleLocale,
  slug: string
): Promise<ArticleLookup | null> {
  const result = await query<
    PublicRow & {
      body_html: string;
      meta_title: string | null;
      meta_description: string | null;
      cover_credit: string | null;
      updated_at: Date | string;
      alternates: Record<string, string> | null;
    }
  >(
    `SELECT ${PUBLIC_COLUMNS}, t.body_html, t.meta_title, t.meta_description, a.cover_credit,
            GREATEST(a.updated_at, t.updated_at) AS updated_at,
            ${ALTERNATES_SQL} AS alternates
     FROM articles a
     JOIN article_translations t ON t.article_id = a.id
     WHERE ${PUBLISHED} AND t.locale = $1 AND t.slug = $2`,
    [locale, slug]
  );
  const row = result.rows[0];
  if (row) {
    return {
      kind: 'article',
      article: {
        ...toSummary(row),
        bodyHtml: row.body_html,
        coverCredit: row.cover_credit,
        metaTitle: row.meta_title,
        metaDescription: row.meta_description,
        updatedAt: toIso(row.updated_at),
        alternates: toAlternates(row.alternates),
      },
    };
  }
  const moved = await query<{ type: ArticleType; slug: string }>(
    `SELECT a.type, t.slug
     FROM article_slug_redirects r
     JOIN articles a ON a.id = r.article_id
     JOIN article_translations t ON t.article_id = a.id AND t.locale = r.locale
     WHERE r.locale = $1 AND r.old_slug = $2 AND ${PUBLISHED}`,
    [locale, slug]
  );
  return moved.rows[0] ? { kind: 'redirect', ...moved.rows[0] } : null;
}

/** Every published article with its slugs per locale (sitemap). */
export async function listArticleSitemap(): Promise<ArticleSitemapEntry[]> {
  const result = await query<{
    type: ArticleType;
    updated_at: Date | string;
    alternates: Record<string, string> | null;
  }>(
    `SELECT a.type,
            GREATEST(a.updated_at, (SELECT MAX(x.updated_at) FROM article_translations x
                                    WHERE x.article_id = a.id)) AS updated_at,
            ${ALTERNATES_SQL} AS alternates
     FROM articles a
     WHERE ${PUBLISHED} AND EXISTS (SELECT 1 FROM article_translations x WHERE x.article_id = a.id)
     ORDER BY a.published_at DESC`
  );
  return result.rows.map((row) => ({
    type: row.type,
    updatedAt: toIso(row.updated_at),
    alternates: toAlternates(row.alternates),
  }));
}

/** Locale from a query string, falling back to the default. */
export const localeParam = (value: string | null): ArticleLocale =>
  isArticleLocale(value) ? value : (DEFAULT_LOCALE as ArticleLocale);
