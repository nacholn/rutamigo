import { fail, ok, readJson } from '@/lib/api-response';
import {
  articleNotFound,
  isUniqueViolation,
  nothingToPublish,
  readArticleId,
  rejectUnknown,
  slugTaken,
} from '@/lib/article-api';
import { canPublish, deleteArticle, getAdminArticle, parseArticleInput, saveArticle } from '@/lib/articles';
import { withTransaction } from '@/lib/db';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

const PATCH_FIELDS = [
  'type',
  'status',
  'publishedAt',
  'showInPrivate',
  'category',
  'sports',
  'coverCredit',
  'translations',
  'removeLocales',
] as const;

/** GET /api/webadmin/articles/:id — AdminArticleDetail with every translation and image. */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const id = readArticleId(params.id);
    if (!id) return articleNotFound();
    const article = await getAdminArticle(id);
    return article ? ok(article) : articleNotFound();
  } catch (error) {
    console.error('[WebAdmin] Article GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/articles/:id — AdminArticleInput. Given translations replace those
 * locales; renaming the slug of a published article keeps the old URL as a 308.
 * 200 AdminArticleDetail · 400 { field } · 404 · 409 { field: 'slug' }.
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readArticleId(params.id);
    if (!id) return articleNotFound();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, PATCH_FIELDS);
    if (unknown) return unknown;
    const parsed = parseArticleInput(body, false);
    if (!parsed.ok) return fail(parsed.error, 400, { field: parsed.field });

    const current = await getAdminArticle(id);
    if (!current) return articleNotFound();

    const value = parsed.value;
    const status = value.status ?? current.status;
    const after = [
      ...current.translations.filter(
        (t) => !value.removeLocales.includes(t.locale) && !value.translations.some((n) => n.locale === t.locale)
      ),
      ...value.translations,
    ];
    if (status === 'published' && !canPublish(after)) return nothingToPublish();

    try {
      await withTransaction((db) => saveArticle(db, id, value));
    } catch (error) {
      if (isUniqueViolation(error)) return slugTaken();
      throw error;
    }
    return ok(await getAdminArticle(id), 200, 'Article saved');
  } catch (error) {
    console.error('[WebAdmin] Article PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/webadmin/articles/:id — for good, with its translations, redirects and images. */
export const DELETE = withAdmin(async (_request, { params }) => {
  try {
    const id = readArticleId(params.id);
    if (!id) return articleNotFound();
    const images = await deleteArticle(id);
    if (!images) return articleNotFound();
    await deleteLocalImagesQuietly(images);
    return ok({ id, deleted: true }, 200, 'Article deleted');
  } catch (error) {
    console.error('[WebAdmin] Article DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
