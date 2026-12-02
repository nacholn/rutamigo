import {
  ARTICLE_IMPORT_LIMITS,
  ARTICLE_LOCALES,
  slugify,
  type ArticleCategory,
  type ArticleImportBundle,
  type ArticleImportItemResult,
  type ArticleImportStatus,
  type SportSlug,
  type AdminArticleDetail,
  type AdminArticleInput,
  type AdminArticleSummary,
  type ArticleLocale,
  type ArticleStatus,
  type TranslatableArticleFields,
  type TranslateArticleResult,
} from '@rutamigo/config';

/** Pure helpers of the article editor (news) in the admin panel. */

export const LOCALE_NAMES: Record<ArticleLocale, string> = { es: 'Español', en: 'Inglés' };

/**
 * Public web origin, for «Ver en la web» and the URL preview. NEXT_PUBLIC_WEB_URL wins; otherwise
 * it is derived from the admin host (admin.rutamigo.com → rutamigo.com, admin-pre.x → pre.x),
 * and localhost:3000 in development.
 */
export function webUrl(location?: { protocol: string; hostname: string }): string {
  const configured = process.env.NEXT_PUBLIC_WEB_URL;
  if (configured) return configured.replace(/\/$/, '');
  if (!location || location.hostname === 'localhost' || location.hostname === '127.0.0.1') return 'http://localhost:3000';
  const host = location.hostname.replace(/^admin(?:-([a-z0-9]+))?\./, (_m, env?: string) => (env ? `${env}.` : ''));
  return `${location.protocol}//${host}`;
}

/** What the table shows: a published article with a future date is "scheduled". */
export type ArticleStatusView = ArticleStatus | 'scheduled';

export function statusView(article: Pick<AdminArticleSummary, 'status' | 'publishedAt'>, now = Date.now()): ArticleStatusView {
  if (article.status !== 'published') return 'draft';
  return article.publishedAt && Date.parse(article.publishedAt) > now ? 'scheduled' : 'published';
}

export const STATUS_LABELS: Record<ArticleStatusView, string> = {
  draft: 'Borrador',
  scheduled: 'Programada',
  published: 'Publicada',
};

export const CATEGORY_LABELS: Record<ArticleCategory, string> = {
  competition: 'Competición',
  event: 'Evento',
  club: 'Clubes',
  general: 'Actualidad',
};

/** Sports of a row or chip list; none = every sport. */
export const sportsLabel = (sports: SportSlug[], labels: Record<SportSlug, string>) =>
  sports.length ? sports.map((s) => labels[s]).join(' · ') : 'Todos los deportes';

/** Adds or removes a sport, keeping the catalogue order. */
export function toggleSport(sports: SportSlug[], sport: SportSlug, order: readonly SportSlug[]): SportSlug[] {
  const next = sports.includes(sport) ? sports.filter((s) => s !== sport) : [...sports, sport];
  return order.filter((s) => next.includes(s));
}

export interface Draft {
  slug: string;
  /** The slug was typed by hand: stop following the title. */
  slugTouched: boolean;
  title: string;
  excerpt: string;
  bodyMd: string;
  metaTitle: string;
  metaDescription: string;
  coverAlt: string;
}

export type Drafts = Partial<Record<ArticleLocale, Draft>>;

export const emptyDraft = (): Draft => ({
  slug: '',
  slugTouched: false,
  title: '',
  excerpt: '',
  bodyMd: '',
  metaTitle: '',
  metaDescription: '',
  coverAlt: '',
});

export function toDrafts(article: AdminArticleDetail): Drafts {
  return Object.fromEntries(
    article.translations.map((t) => [
      t.locale,
      {
        slug: t.slug,
        slugTouched: true,
        title: t.title,
        excerpt: t.excerpt,
        bodyMd: t.bodyMd,
        metaTitle: t.metaTitle ?? '',
        metaDescription: t.metaDescription ?? '',
        coverAlt: t.coverAlt ?? '',
      } satisfies Draft,
    ])
  );
}

/** ISO ⇄ the value of <input type="datetime-local"> (local time, minutes). */
export const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

/** Article-level fields of the editor (the per-language texts are the drafts). */
export interface ArticleForm {
  publishedAt: string;
  showInPrivate: boolean;
  category: ArticleCategory;
  sports: SportSlug[];
  coverCredit: string;
}

export const toArticleForm = (article: AdminArticleDetail): ArticleForm => ({
  publishedAt: toLocalInput(article.publishedAt),
  showInPrivate: article.showInPrivate,
  category: article.category,
  sports: article.sports,
  coverCredit: article.coverCredit ?? '',
});

/** Body of the PATCH: every translation in the form, and the ones removed since loading. */
export function buildArticlePatch(
  article: AdminArticleDetail,
  form: ArticleForm,
  drafts: Drafts,
  status: ArticleStatus
): AdminArticleInput {
  const locales = ARTICLE_LOCALES.filter((l) => drafts[l]);
  return {
    status,
    publishedAt: fromLocalInput(form.publishedAt),
    showInPrivate: form.showInPrivate,
    category: form.category,
    sports: form.sports,
    coverCredit: form.coverCredit.trim() || null,
    translations: locales.map((locale) => {
      const d = drafts[locale]!;
      return {
        locale,
        slug: d.slug || slugify(d.title),
        title: d.title,
        excerpt: d.excerpt,
        bodyMd: d.bodyMd,
        metaTitle: d.metaTitle || null,
        metaDescription: d.metaDescription || null,
        coverAlt: d.coverAlt || null,
      };
    }),
    removeLocales: article.translations.map((t) => t.locale).filter((l) => !drafts[l]),
  };
}

/** Spanish message for an error answer of the article endpoints, by `details.field` / `details.code`. */
export function articleErrorMessage(result: { error: string; status: number; details?: unknown }): string {
  const details = (result.details ?? {}) as { field?: string; code?: string };
  if (details.code === 'translation_unavailable') {
    return 'La traducción automática no está configurada (falta DEEPL_API_KEY o GOOGLE_TRANSLATE_API_KEY en el backend).';
  }
  if (details.code === 'translation_failed') return 'El servicio de traducción ha fallado. Prueba otra vez en un rato.';
  if (details.field === 'slug') return 'Esa URL ya la usa otra noticia en ese idioma. Cámbiala.';
  if (details.field === 'status') return 'Para publicar hace falta un título y algo de texto.';
  if (details.field?.startsWith('translations.')) return `Revisa el campo ${details.field.split('.').pop()}: ${result.error}`;
  return result.error;
}

/** Texts of a draft the translate button sends (empty ones are skipped). */
export function translatableFields(draft: Draft): TranslatableArticleFields {
  const fields: TranslatableArticleFields = {};
  for (const key of ['title', 'excerpt', 'bodyMd', 'metaTitle', 'metaDescription', 'coverAlt'] as const) {
    if (draft[key].trim()) fields[key] = draft[key];
  }
  return fields;
}

/**
 * The target draft after a machine translation: translated texts replace the ones sent, and
 * the slug follows the translated title unless it was already typed by hand.
 */
export function applyTranslation(target: Draft | undefined, result: TranslateArticleResult): Draft {
  const base = target ?? emptyDraft();
  const next: Draft = { ...base };
  for (const [key, value] of Object.entries(result.fields) as [keyof TranslatableArticleFields, string][]) {
    next[key] = value;
  }
  if (!base.slugTouched && result.slug) next.slug = result.slug;
  return next;
}

/** A draft with any text in it (overwriting it needs a confirmation). */
export const hasText = (draft: Draft | undefined) =>
  !!draft && Object.values(translatableFields(draft)).some((value) => value?.trim());

// ── Import ───────────────────────────────────────────────────────────────────────

export type ImportFile = { ok: true; bundle: ArticleImportBundle } | { ok: false; error: string };

/** Reads the chosen file: JSON with `version: 1` and 1–100 items (the backend checks the rest). */
export function parseImportFile(text: string): ImportFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'El fichero no es un JSON válido.' };
  }
  const bundle = data as Partial<ArticleImportBundle> | null;
  if (!bundle || typeof bundle !== 'object' || bundle.version !== 1) {
    return { ok: false, error: 'El fichero no tiene el formato de importación (version: 1).' };
  }
  if (!Array.isArray(bundle.items) || bundle.items.length === 0) {
    return { ok: false, error: 'El fichero no trae ninguna noticia.' };
  }
  if (bundle.items.length > ARTICLE_IMPORT_LIMITS.maxItems) {
    return { ok: false, error: `Como mucho ${ARTICLE_IMPORT_LIMITS.maxItems} noticias por fichero.` };
  }
  return { ok: true, bundle: { version: 1, items: bundle.items } };
}

export const IMPORT_STATUS_LABELS: Record<ArticleImportStatus, string> = {
  valid: 'Se creará',
  created: 'Creada',
  skipped: 'Ya existe',
  failed: 'Error',
};

/** Why a row was skipped or failed, or the warning of a created one, in Spanish. */
export function importReason(row: ArticleImportItemResult): string | null {
  switch (row.reason) {
    case 'exists':
      return 'Ya hay una noticia con esa URL: no se toca.';
    case 'invalid':
      return `Dato no válido: ${row.field ?? 'desconocido'}.`;
    case 'image':
      return 'Creada sin portada: la foto no se pudo descargar.';
    case 'error':
      return 'Error al guardarla. Prueba a importar otra vez.';
    default:
      return null;
  }
}
