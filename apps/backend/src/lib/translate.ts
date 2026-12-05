import {
  ARTICLE_LIMITS,
  slugify,
  isReservedArticleSlug,
  TRANSLATABLE_ARTICLE_FIELDS,
  type ArticleLocale,
  type TranslatableArticleField,
  type TranslatableArticleFields,
  type TranslateArticleResult,
} from '@rutamigo/config';
import { env } from './env';

/**
 * Machine translation for the webadmin "Translate" button of articles.
 *
 * Providers, in order: DeepL (best quality for es↔en; free tier 500k chars/month) and Google
 * Cloud Translation v2 as fallback. Each provider is tried on its own: an error or an exhausted
 * quota in DeepL (403/456…) falls through to Google. No key at all → TranslationUnavailableError.
 *
 * Markdown is never sent raw: each line is split into its block prefix (`## `, `- `, `1. `,
 * `> `), kept as is, and its text, where inline syntax becomes XML-like tags the translators
 * keep in place — **b** → <b>, *i* → <i>, [label](url) → <a id>, ![alt](url) → <m id>, code spans
 * and bare URLs → <x id/> — so labels and alt texts are translated but URLs and code never are.
 * Code blocks, blank lines and separators are not sent.
 */

export type TranslationProvider = TranslateArticleResult['provider'];

export class TranslationUnavailableError extends Error {
  constructor() {
    super('No translation provider configured');
    this.name = 'TranslationUnavailableError';
  }
}

export class TranslationFailedError extends Error {
  constructor() {
    super('Every translation provider failed');
    this.name = 'TranslationFailedError';
  }
}

export function isTranslationConfigured(): boolean {
  return Boolean(env.deeplApiKey || env.googleTranslateApiKey);
}

// ── Text <-> tagged text ─────────────────────────────────────────────────────────

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const unescapeXml = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** One line's text as tagged XML, plus what the tags stand for. */
interface Tagged {
  xml: string;
  tokens: string[];
}

/**
 * Inline Markdown → tagged XML. `tokens[n]` holds the URL of <a id=n>/<m id=n> or the literal
 * text of <x id=n/>.
 */
export function tagInline(text: string): Tagged {
  const tokens: string[] = [];
  const keep = (value: string) => {
    tokens.push(value);
    return tokens.length - 1;
  };
  const marks: string[] = [];
  const mark = (xml: string) => {
    marks.push(xml);
    return `\u0001${marks.length - 1}\u0001`;
  };

  let out = text
    // code spans and bare URLs: never translated
    .replace(/`[^`]+`/g, (m) => mark(`<x id="${keep(m)}"/>`))
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, url: string) =>
      mark(`<m id="${keep(url)}">`) + alt + mark('</m>')
    )
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) =>
      mark(`<a id="${keep(url)}">`) + label + mark('</a>')
    )
    .replace(/https?:\/\/[^\s<>()]+/g, (m) => mark(`<x id="${keep(m)}"/>`))
    .replace(/\*\*([^*]+)\*\*/g, (_m, inner: string) => mark('<b>') + inner + mark('</b>'))
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, (_m, before: string, inner: string) => before + mark('<i>') + inner + mark('</i>'));

  // Escape only the text around the tags, then put the tags back.
  // eslint-disable-next-line no-control-regex -- \u0001 marks the tag placeholders above
  out = out.split(/(\u0001\d+\u0001)/).map((part) => {
    // eslint-disable-next-line no-control-regex -- see above
    const placeholder = /^\u0001(\d+)\u0001$/.exec(part);
    return placeholder ? marks[Number(placeholder[1])] : escapeXml(part);
  }).join('');
  return { xml: out, tokens };
}

/** Tagged XML a translator returned → inline Markdown. Unknown leftovers are dropped. */
export function untagInline(xml: string, tokens: string[]): string {
  const token = (id: string) => tokens[Number(id)] ?? '';
  const md = xml
    .replace(/<x id="(\d+)"\s*\/?>(?:<\/x>)?/g, (_m, id: string) => `\u0002${id}\u0002`)
    .replace(/<m id="(\d+)">([\s\S]*?)<\/m>/g, (_m, id: string, alt: string) => `![${alt.trim()}](\u0002${id}\u0002)`)
    .replace(/<a id="(\d+)">([\s\S]*?)<\/a>/g, (_m, id: string, label: string) => `[${label.trim()}](\u0002${id}\u0002)`)
    .replace(/<b>([\s\S]*?)<\/b>/g, (_m, inner: string) => `**${inner.trim()}**`)
    .replace(/<i>([\s\S]*?)<\/i>/g, (_m, inner: string) => `*${inner.trim()}*`)
    .replace(/<[^>]+>/g, '');
  // Unescape the text first, then restore the raw tokens (URLs and code may contain `&`).
  // eslint-disable-next-line no-control-regex -- \u0002 marks the restored tokens
  return unescapeXml(md).replace(/\u0002(\d+)\u0002/g, (_m, id: string) => token(id));
}

const BLOCK_PREFIX = /^(\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)*)(.*)$/;
const SEPARATOR = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;

/** A Markdown text split into lines to keep and lines whose text is translated. */
interface Plan {
  lines: Array<{ keep: string } | { prefix: string; tokens: string[]; index: number }>;
  segments: string[];
}

export function planMarkdown(markdown: string): Plan {
  const plan: Plan = { lines: [], segments: [] };
  let inFence = false;
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      plan.lines.push({ keep: line });
      continue;
    }
    if (inFence || !line.trim() || SEPARATOR.test(line)) {
      plan.lines.push({ keep: line });
      continue;
    }
    const [, prefix, text] = BLOCK_PREFIX.exec(line)!;
    if (!text.trim()) {
      plan.lines.push({ keep: line });
      continue;
    }
    const tagged = tagInline(text);
    plan.lines.push({ prefix, tokens: tagged.tokens, index: plan.segments.length });
    plan.segments.push(tagged.xml);
  }
  return plan;
}

export function assembleMarkdown(plan: Plan, translated: string[]): string {
  return plan.lines
    .map((line) =>
      'keep' in line ? line.keep : line.prefix + untagInline(translated[line.index] ?? '', line.tokens).trim()
    )
    .join('\n');
}

// ── Providers ────────────────────────────────────────────────────────────────────

/** Segments per request and characters per request (both providers accept these). */
const BATCH_MAX_SEGMENTS = 50;
const BATCH_MAX_CHARS = 25_000;

function batches(texts: string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let chars = 0;
  for (const text of texts) {
    if (current.length && (current.length >= BATCH_MAX_SEGMENTS || chars + text.length > BATCH_MAX_CHARS)) {
      out.push(current);
      current = [];
      chars = 0;
    }
    current.push(text);
    chars += text.length;
  }
  if (current.length) out.push(current);
  return out;
}

/** DeepL target codes: English needs a variant. */
const DEEPL_TARGET: Record<ArticleLocale, string> = { es: 'ES', en: 'EN-GB' };

async function deeplBatch(key: string, texts: string[], from: ArticleLocale, to: ArticleLocale): Promise<string[]> {
  const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const response = await fetch(`${host}/v2/translate`, {
    method: 'POST',
    headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: texts,
      source_lang: from.toUpperCase(),
      target_lang: DEEPL_TARGET[to],
      tag_handling: 'xml',
      ignore_tags: ['x'],
      preserve_formatting: true,
    }),
  });
  if (!response.ok) throw new Error(`DeepL responded ${response.status}`);
  const data = (await response.json()) as { translations?: { text: string }[] };
  const out = data.translations?.map((t) => t.text) ?? [];
  if (out.length !== texts.length) throw new Error('DeepL returned a different number of texts');
  return out;
}

async function googleBatch(key: string, texts: string[], from: ArticleLocale, to: ArticleLocale): Promise<string[]> {
  const response = await fetch('https://translation.googleapis.com/language/translate/v2', {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: texts, source: from, target: to, format: 'html' }),
  });
  if (!response.ok) throw new Error(`Google Translate responded ${response.status}`);
  const data = (await response.json()) as { data?: { translations?: { translatedText: string }[] } };
  const out = data.data?.translations?.map((t) => t.translatedText) ?? [];
  if (out.length !== texts.length) throw new Error('Google Translate returned a different number of texts');
  return out;
}

type BatchFn = (key: string, texts: string[], from: ArticleLocale, to: ArticleLocale) => Promise<string[]>;

/**
 * Translates already tagged XML segments (same order back). Tries DeepL, then Google.
 * Throws TranslationUnavailableError (no key) or TranslationFailedError (every provider failed).
 */
export async function translateSegments(
  segments: string[],
  from: ArticleLocale,
  to: ArticleLocale
): Promise<{ texts: string[]; provider: TranslationProvider }> {
  const providers: Array<[TranslationProvider, string, BatchFn]> = [];
  if (env.deeplApiKey) providers.push(['deepl', env.deeplApiKey, deeplBatch]);
  if (env.googleTranslateApiKey) providers.push(['google', env.googleTranslateApiKey, googleBatch]);
  if (!providers.length) throw new TranslationUnavailableError();
  if (!segments.length) return { texts: [], provider: providers[0][0] };

  for (const [provider, key, run] of providers) {
    try {
      const texts: string[] = [];
      for (const batch of batches(segments)) texts.push(...(await run(key, batch, from, to)));
      return { texts, provider };
    } catch (error) {
      console.error(`[translate] ${provider} failed:`, error);
    }
  }
  throw new TranslationFailedError();
}

// ── Articles ─────────────────────────────────────────────────────────────────────

const FIELD_MAX: Record<TranslatableArticleField, number> = {
  title: ARTICLE_LIMITS.titleMax,
  excerpt: ARTICLE_LIMITS.excerptMax,
  bodyMd: ARTICLE_LIMITS.bodyMax,
  metaTitle: ARTICLE_LIMITS.metaTitleMax,
  metaDescription: ARTICLE_LIMITS.metaDescriptionMax,
  coverAlt: ARTICLE_LIMITS.coverAltMax,
};

/** Cuts a translated text that grew past its column, at a word boundary when possible. */
export function fitLength(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
}

/**
 * Translates the given fields of one article translation. Plain fields go as one segment each;
 * the Markdown body line by line (see planMarkdown). Everything is sent in as few requests as
 * possible, and results are cut to the column sizes. Proposes a slug from the translated title.
 */
export async function translateArticleFields(
  fields: TranslatableArticleFields,
  from: ArticleLocale,
  to: ArticleLocale
): Promise<TranslateArticleResult> {
  const segments: string[] = [];
  const plain: Array<[TranslatableArticleField, number]> = [];
  for (const field of TRANSLATABLE_ARTICLE_FIELDS) {
    const value = fields[field];
    if (field === 'bodyMd' || !value?.trim()) continue;
    plain.push([field, segments.length]);
    segments.push(escapeXml(value.trim()));
  }
  const bodyPlan = fields.bodyMd?.trim() ? planMarkdown(fields.bodyMd) : null;
  const bodyStart = segments.length;
  if (bodyPlan) segments.push(...bodyPlan.segments);

  const { texts, provider } = await translateSegments(segments, from, to);

  const out: TranslatableArticleFields = {};
  for (const [field, index] of plain) {
    out[field] = fitLength(unescapeXml(texts[index].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(), FIELD_MAX[field]);
  }
  if (bodyPlan) out.bodyMd = fitLength(assembleMarkdown(bodyPlan, texts.slice(bodyStart)), FIELD_MAX.bodyMd);

  const folded = out.title ? slugify(out.title) || null : null;
  // A landing word («running», «eventos») is not a valid article slug: suggest it with a suffix.
  const slug = folded && isReservedArticleSlug(folded) ? `${folded}-1` : folded;
  return { fields: out, slug, provider };
}
