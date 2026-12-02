import {
  ARTICLE_LIMITS,
  isArticleLocale,
  TRANSLATABLE_ARTICLE_FIELDS,
  type TranslatableArticleFields,
} from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { TranslationFailedError, TranslationUnavailableError, translateArticleFields } from '@/lib/translate';

export const dynamic = 'force-dynamic';

/** Body plus every short field: enough for any article. */
const MAX_CHARS = ARTICLE_LIMITS.bodyMax + 2_000;

/**
 * POST /api/webadmin/articles/translate { from, to, fields } — machine translation of one
 * article translation (DeepL, Google as fallback). Nothing is saved: the editor fills the other
 * language's draft for review. 200 TranslateArticleResult · 400 { field } ·
 * 503 { code: 'translation_unavailable' } (no key) · 502 { code: 'translation_failed' }.
 */
export const POST = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['from', 'to', 'fields']);
    if (unknown) return unknown;
    const { from, to } = body;
    if (!isArticleLocale(from)) return fail('Unknown language', 400, { field: 'from' });
    if (!isArticleLocale(to) || to === from) return fail('Unknown language', 400, { field: 'to' });
    if (!body.fields || typeof body.fields !== 'object' || Array.isArray(body.fields)) {
      return fail('Invalid fields', 400, { field: 'fields' });
    }
    const raw = body.fields as Record<string, unknown>;
    const fieldsUnknown = rejectUnknown(raw, TRANSLATABLE_ARTICLE_FIELDS);
    if (fieldsUnknown) return fieldsUnknown;
    const fields: TranslatableArticleFields = {};
    let total = 0;
    for (const key of TRANSLATABLE_ARTICLE_FIELDS) {
      const value = raw[key];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'string') return fail('Invalid text', 400, { field: `fields.${key}` });
      fields[key] = value;
      total += value.length;
    }
    if (!Object.values(fields).some((v) => v?.trim())) return fail('Nothing to translate', 400, { field: 'fields' });
    if (total > MAX_CHARS) return fail('Text too long', 400, { field: 'fields' });

    return ok(await translateArticleFields(fields, from, to));
  } catch (error) {
    if (error instanceof TranslationUnavailableError) {
      return fail('Translation is not configured', 503, { code: 'translation_unavailable' });
    }
    if (error instanceof TranslationFailedError) {
      return fail('The translation service failed', 502, { code: 'translation_failed' });
    }
    console.error('[WebAdmin] Article translate error:', error);
    return fail('Internal server error', 500);
  }
});
