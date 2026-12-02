import { isImagePathBase } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { articleNotFound, readArticleId, rejectUnknown } from '@/lib/article-api';
import { addArticleImage, articleExists, removeArticleImage, setArticleCover } from '@/lib/articles';
import { readForm, readSingleFile, rejectUnknownForm } from '@/lib/form-data';
import { fileErrorResponse } from '@/lib/image-api';
import { FileValidationError } from '@/lib/local-files';
import { deleteLocalImagesQuietly, processAndSaveImage } from '@/lib/local-images';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';

const imageNotFound = () => fail('Image not found', 404, { reason: 'image_not_found' });

/**
 * POST /api/webadmin/articles/:id/images — multipart `image` (10 MB max) and optional
 * `cover=true`. Stored in four WebP sizes; 201 `{ pathBase }`, inserted in the body as
 * `![description](/uploads/images/{pathBase}_768.webp)`. 400/413 { field: 'image', code } · 404.
 */
export const POST = withAdmin(async (request, { params }) => {
  try {
    const id = readArticleId(params.id);
    if (!id) return articleNotFound();
    const parsed = await readForm(request);
    if (!parsed.ok) return parsed.response;
    const unknown = rejectUnknownForm(parsed.form, ['image', 'cover']);
    if (unknown) return unknown;
    const file = await readSingleFile(parsed.form, 'image');
    if (!file.ok) return file.response;
    if (!(await articleExists(id))) return articleNotFound();

    let pathBase: string;
    try {
      pathBase = await processAndSaveImage(file.buffer, 'articles', id);
    } catch (error) {
      if (error instanceof FileValidationError) return fileErrorResponse(error, 'image');
      throw error;
    }
    try {
      await addArticleImage(id, pathBase, parsed.form.get('cover') === 'true');
    } catch (error) {
      await deleteLocalImagesQuietly([pathBase]);
      throw error;
    }
    return ok({ pathBase }, 201, 'Image uploaded');
  } catch (error) {
    console.error('[WebAdmin] Article image POST error:', error);
    return fail('Internal server error', 500);
  }
});

/** PATCH /api/webadmin/articles/:id/images `{ cover: pathBase | null }` — sets or clears the cover. */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readArticleId(params.id);
    if (!id) return articleNotFound();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['cover']);
    if (unknown) return unknown;
    const cover = body.cover;
    if (cover !== null && !isImagePathBase(cover)) return fail('Invalid image', 400, { field: 'cover' });
    if (!(await articleExists(id))) return articleNotFound();
    if (!(await setArticleCover(id, cover))) return imageNotFound();
    return ok({ id, coverImage: cover }, 200, 'Cover updated');
  } catch (error) {
    console.error('[WebAdmin] Article image PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/webadmin/articles/:id/images?path={pathBase} — removes it (and the cover if it was). */
export const DELETE = withAdmin(async (request, { params }) => {
  try {
    const id = readArticleId(params.id);
    if (!id) return articleNotFound();
    const pathBase = request.nextUrl.searchParams.get('path') ?? '';
    if (!isImagePathBase(pathBase)) return fail('Invalid image', 400, { field: 'path' });
    if (!(await removeArticleImage(id, pathBase))) return imageNotFound();
    await deleteLocalImagesQuietly([pathBase]);
    return ok({ id, deleted: true }, 200, 'Image deleted');
  } catch (error) {
    console.error('[WebAdmin] Article image DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
