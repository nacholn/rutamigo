/**
 * Articles: news written in webadmin and published on the public web for SEO. Each article has
 * one translation per locale with its own slug, and the URL section is translated too:
 * /es/noticias/{slug} · /en/news/{slug}. Only `news` exists for now; another type (guides…) is
 * one entry in ARTICLE_TYPES + ARTICLE_SECTIONS. See docs/features/FEATURE_ARTICLES.md.
 */

import { WEB_LOCALES, type WebLocale } from './constants';
import { IMAGE_LIMITS } from './images';
import type { SportSlug } from './sports';

export const ARTICLE_TYPES = ['news'] as const;
export type ArticleType = (typeof ARTICLE_TYPES)[number];

export const ARTICLE_STATUSES = ['draft', 'published'] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

/** Languages an article can be written in (the ones the web serves). */
export const ARTICLE_LOCALES = WEB_LOCALES;
export type ArticleLocale = WebLocale;

/**
 * What a news item is about (filter chips on the web and in the panel). The sports are a separate,
 * optional list (article_sports): none = general, shown for every sport.
 */
export const ARTICLE_CATEGORIES = ['competition', 'event', 'club', 'general'] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];
export const DEFAULT_ARTICLE_CATEGORY: ArticleCategory = 'general';

export function isArticleCategory(value: unknown): value is ArticleCategory {
  return typeof value === 'string' && (ARTICLE_CATEGORIES as readonly string[]).includes(value);
}

export function isArticleType(value: unknown): value is ArticleType {
  return typeof value === 'string' && (ARTICLE_TYPES as readonly string[]).includes(value);
}

export function isArticleStatus(value: unknown): value is ArticleStatus {
  return typeof value === 'string' && (ARTICLE_STATUSES as readonly string[]).includes(value);
}

export function isArticleLocale(value: unknown): value is ArticleLocale {
  return typeof value === 'string' && (ARTICLE_LOCALES as readonly string[]).includes(value);
}

/** Column sizes (migration `articles`) and SEO targets for the editor's checklist. */
export const ARTICLE_LIMITS = {
  titleMax: 160,
  slugMax: 120,
  excerptMax: 300,
  metaTitleMax: 70,
  metaDescriptionMax: 170,
  coverAltMax: 200,
  coverCreditMax: 300,
  bodyMax: 100_000,
  /** Good lengths for search results (characters). */
  metaTitleIdeal: [30, 60],
  metaDescriptionIdeal: [120, 160],
  /** Page size of the public lists. */
  pageSize: 12,
  listMax: 50,
} as const;

/**
 * Translated URL section of each type. The Next route is /[locale]/news; the web middleware
 * (next-intl `pathnames`) maps the Spanish one.
 */
export const ARTICLE_SECTIONS: Record<ArticleType, Record<ArticleLocale, string>> = {
  news: { es: 'noticias', en: 'news' },
};

/** Public path of a list (`slug` omitted) or of one article, e.g. `/es/noticias/quedada`. */
export function articlePath(locale: ArticleLocale, type: ArticleType, slug?: string): string {
  const base = `/${locale}/${ARTICLE_SECTIONS[type][locale]}`;
  return slug ? `${base}/${slug}` : base;
}

// ── Landing pages of a list: /es/noticias/competiciones, /en/news/running ────────────

/**
 * Translated URL segment of each category and sport landing (SEO pages of one filter). They live
 * at the same depth as the articles, so these words can never be an article slug
 * (`isReservedArticleSlug`).
 */
export const ARTICLE_CATEGORY_SEGMENTS: Record<ArticleCategory, Record<ArticleLocale, string>> = {
  competition: { es: 'competiciones', en: 'races' },
  event: { es: 'eventos', en: 'events' },
  club: { es: 'clubes', en: 'clubs' },
  general: { es: 'actualidad', en: 'latest' },
};

export const ARTICLE_SPORT_SEGMENTS: Record<SportSlug, Record<ArticleLocale, string>> = {
  running: { es: 'running', en: 'running' },
  trail: { es: 'trail', en: 'trail' },
  trekking: { es: 'trekking', en: 'hiking' },
  cycling: { es: 'ciclismo', en: 'cycling' },
};

/** One landing: a single category or a single sport. */
export type ArticleLanding = { kind: 'category'; value: ArticleCategory } | { kind: 'sport'; value: SportSlug };

/** The landing a URL segment names in `locale`, or null (then it is an article slug). */
export function parseArticleLanding(locale: ArticleLocale, segment: string): ArticleLanding | null {
  for (const [value, segments] of Object.entries(ARTICLE_CATEGORY_SEGMENTS)) {
    if (segments[locale] === segment) return { kind: 'category', value: value as ArticleCategory };
  }
  for (const [value, segments] of Object.entries(ARTICLE_SPORT_SEGMENTS)) {
    if (segments[locale] === segment) return { kind: 'sport', value: value as SportSlug };
  }
  return null;
}

export function articleLandingSegment(locale: ArticleLocale, landing: ArticleLanding): string {
  return landing.kind === 'category'
    ? ARTICLE_CATEGORY_SEGMENTS[landing.value][locale]
    : ARTICLE_SPORT_SEGMENTS[landing.value][locale];
}

/** `/es/noticias/competiciones`, `/en/news/hiking`. */
export function articleLandingPath(locale: ArticleLocale, type: ArticleType, landing: ArticleLanding): string {
  return articlePath(locale, type, articleLandingSegment(locale, landing));
}

/** Every landing of a list: the four categories, then the sports. */
export const ARTICLE_LANDINGS: readonly ArticleLanding[] = [
  ...ARTICLE_CATEGORIES.map((value) => ({ kind: 'category' as const, value })),
  ...(Object.keys(ARTICLE_SPORT_SEGMENTS) as SportSlug[]).map((value) => ({ kind: 'sport' as const, value })),
];

/**
 * The landing a filter combination lives at: the category when there is one (the sport then
 * goes in `?sport=`), else the sport, else none (the bare list).
 */
export function primaryArticleLanding(filters: {
  category: ArticleCategory | null;
  sport: SportSlug | null;
}): ArticleLanding | null {
  if (filters.category) return { kind: 'category', value: filters.category };
  if (filters.sport) return { kind: 'sport', value: filters.sport };
  return null;
}

/** Every landing segment, in any language: reserved as article slugs. */
export const RESERVED_ARTICLE_SLUGS: ReadonlySet<string> = new Set(
  [...Object.values(ARTICLE_CATEGORY_SEGMENTS), ...Object.values(ARTICLE_SPORT_SEGMENTS)].flatMap((s) => Object.values(s))
);

export const isReservedArticleSlug = (slug: string): boolean => RESERVED_ARTICLE_SLUGS.has(slug);

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isArticleSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= ARTICLE_LIMITS.slugMax && SLUG_RE.test(value);
}

/**
 * URL slug from a title: lower case, accents and ñ folded («Ruta por la sierra» →
 * «ruta-por-la-sierra»), anything else becomes a hyphen. Cut at a word boundary within the limit.
 */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= ARTICLE_LIMITS.slugMax) return slug;
  const cut = slug.slice(0, ARTICLE_LIMITS.slugMax);
  const lastHyphen = cut.lastIndexOf('-');
  return (lastHyphen > 20 ? cut.slice(0, lastHyphen) : cut).replace(/-+$/, '');
}

/** Rough reading time of a Markdown text (200 words per minute, at least 1). */
export function readingMinutes(markdown: string): number {
  const words = markdown.replace(/[#>*_`[\]()!-]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

// ── Public DTOs ──────────────────────────────────────────────────────────────────

/** Slugs of the translations, per locale (for hreflang and the language switch). */
export type ArticleAlternates = Partial<Record<ArticleLocale, string>>;

/** GET /api/public/articles — one card of a list. */
export interface ArticleSummary {
  id: string;
  type: ArticleType;
  locale: ArticleLocale;
  slug: string;
  title: string;
  excerpt: string;
  /** Image path base (`articles/{id}/{imageId}`) or null. */
  coverImage: string | null;
  coverAlt: string | null;
  publishedAt: string;
  readingMinutes: number;
  category: ArticleCategory;
  /** Empty = general (every sport). */
  sports: SportSlug[];
}

/** GET /api/public/articles/[locale]/[slug] — the article itself. */
export interface ArticleDetail extends ArticleSummary {
  bodyHtml: string;
  /** Author and licence of the cover photo; the web shows «Foto: …». */
  coverCredit: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  updatedAt: string;
  alternates: ArticleAlternates;
}

/** The slug was renamed: the web answers with a 308 to the current one. */
export type ArticleLookup =
  | { kind: 'article'; article: ArticleDetail }
  | { kind: 'redirect'; type: ArticleType; slug: string };

/** GET /api/public/articles/sitemap */
export interface ArticleSitemapEntry {
  type: ArticleType;
  updatedAt: string;
  alternates: ArticleAlternates;
}

// ── Webadmin DTOs ────────────────────────────────────────────────────────────────

export interface AdminArticleTranslation {
  locale: ArticleLocale;
  slug: string;
  title: string;
  excerpt: string;
  bodyMd: string;
  metaTitle: string | null;
  metaDescription: string | null;
  coverAlt: string | null;
}

/** A row of the admin article table. */
export interface AdminArticleSummary {
  id: string;
  type: ArticleType;
  status: ArticleStatus;
  publishedAt: string | null;
  /** Title in the default locale, or the first one there is. */
  title: string;
  locales: ArticleLocale[];
  updatedAt: string;
  category: ArticleCategory;
  sports: SportSlug[];
}

/** What the article editor loads and saves. */
export interface AdminArticleDetail {
  id: string;
  type: ArticleType;
  status: ArticleStatus;
  publishedAt: string | null;
  coverImage: string | null;
  coverCredit: string | null;
  showInPrivate: boolean;
  category: ArticleCategory;
  /** Empty = general (every sport). */
  sports: SportSlug[];
  translations: AdminArticleTranslation[];
  /** Every image uploaded for the article, newest first (to insert in the body). */
  images: string[];
}

/** One translation as POST/PATCH /api/webadmin/articles[/id] receive it. */
export interface AdminArticleTranslationInput {
  locale: ArticleLocale;
  slug?: string;
  title: string;
  excerpt?: string;
  bodyMd?: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  coverAlt?: string | null;
}

/** Body of POST/PATCH /api/webadmin/articles[/id]; translations replace the given locales. */
export interface AdminArticleInput {
  type?: ArticleType;
  status?: ArticleStatus;
  /** ISO date; empty = now when publishing; future = scheduled. */
  publishedAt?: string | null;
  showInPrivate?: boolean;
  category?: ArticleCategory;
  /** Replaces the article's sports; [] = general. */
  sports?: SportSlug[];
  coverCredit?: string | null;
  translations?: AdminArticleTranslationInput[];
  /** Locales whose translation is removed. */
  removeLocales?: ArticleLocale[];
}

// ── Import (webadmin) ────────────────────────────────────────────────────────────

/**
 * Hosts a cover photo of an import may be downloaded from (the backend fetches it). Only
 * Wikimedia Commons: freely licensed photos with a known author, and no request to arbitrary
 * hosts from the server (SSRF).
 */
export const ARTICLE_IMAGE_HOSTS = ['upload.wikimedia.org'] as const;

export const ARTICLE_IMPORT_LIMITS = {
  maxItems: 100,
  /** Largest cover photo downloaded (bytes): the same cap as any uploaded photo. */
  maxImageBytes: IMAGE_LIMITS.maxBytes,
  /** Download timeout of one photo (ms). */
  imageTimeoutMs: 15_000,
} as const;

/** One article of an import file: the same fields as the editor saves, plus its cover photo. */
export interface ArticleImportItem extends Omit<AdminArticleInput, 'removeLocales'> {
  /** `https://upload.wikimedia.org/…` and its credit («Autor · Licencia · Wikimedia Commons»). */
  cover?: { url: string; credit: string } | null;
}

/** File the import page reads (data/news-import/*.json). */
export interface ArticleImportBundle {
  version: 1;
  items: ArticleImportItem[];
}

/** POST /api/webadmin/articles/import body. `dryRun` validates and writes nothing. */
export interface ArticleImportRequest extends ArticleImportBundle {
  dryRun?: boolean;
}

export type ArticleImportStatus = 'created' | 'skipped' | 'failed' | 'valid';

export interface ArticleImportItemResult {
  /** Position in the file (0-based). */
  index: number;
  /** Spanish slug (or the first translation's): identifies the item in the report. */
  key: string;
  title: string;
  status: ArticleImportStatus;
  /** The draft created (status `created`). */
  id?: string;
  /**
   * Why it was skipped / failed, or a warning on a created one:
   * `exists` (slug already used), `invalid` (+ field), `image` (created without cover), `error`.
   */
  reason?: 'exists' | 'invalid' | 'image' | 'error';
  field?: string;
}

export interface ArticleImportResult {
  dryRun: boolean;
  items: ArticleImportItemResult[];
}

// ── Machine translation (webadmin) ───────────────────────────────────────────────

/** Texts of one translation that the translate button sends. Missing = not translated. */
export const TRANSLATABLE_ARTICLE_FIELDS = [
  'title',
  'excerpt',
  'bodyMd',
  'metaTitle',
  'metaDescription',
  'coverAlt',
] as const;
export type TranslatableArticleField = (typeof TRANSLATABLE_ARTICLE_FIELDS)[number];
export type TranslatableArticleFields = Partial<Record<TranslatableArticleField, string>>;

/** POST /api/webadmin/articles/translate */
export interface TranslateArticleInput {
  from: ArticleLocale;
  to: ArticleLocale;
  fields: TranslatableArticleFields;
}

/** Translated texts plus a slug proposed from the translated title. */
export interface TranslateArticleResult {
  fields: TranslatableArticleFields;
  slug: string | null;
  /** Service that answered (shown in the admin toast). */
  provider: 'deepl' | 'google';
}
