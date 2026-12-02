import type { NextResponse } from 'next/server';
import { isArticleCategory, isSportSlug, type ApiResponse, type ArticleCategory, type SportSlug } from '@rutamigo/config';
import { fail } from './api-response';
import { isUuid } from './validation';

/** Responses and checks shared by the article routes (public, private and webadmin). */

type Failure = NextResponse<ApiResponse>;

export const articleNotFound = () => fail('Article not found', 404, { reason: 'article_not_found' });
export const slugTaken = () => fail('That URL is already used', 409, { field: 'slug', code: 'taken' });
export const nothingToPublish = () =>
  fail('Write a title and some text before publishing', 400, { field: 'status', code: 'empty' });

/** Lower-cased article id from a route param, or null. */
export const readArticleId = (value: unknown): string | null => (isUuid(value) ? value.toLowerCase() : null);

/** 400 { field } for the first key of a JSON body the endpoint does not accept; null when clean. */
export function rejectUnknown(body: Record<string, unknown>, allowed: readonly string[]): Failure | null {
  const extra = Object.keys(body).find((key) => !allowed.includes(key));
  return extra ? fail('Unknown field', 400, { field: extra, code: 'unknown' }) : null;
}

/** PostgreSQL unique violation (a slug already used in that language). */
export const isUniqueViolation = (error: unknown): boolean =>
  !!error && typeof error === 'object' && (error as { code?: unknown }).code === '23505';

/** Cache headers of the public article endpoints. */
export function cachePublic<T extends NextResponse>(response: T, seconds = 600): T {
  response.headers.set('Cache-Control', `public, s-maxage=${seconds}, stale-while-revalidate=${seconds * 6}`);
  return response;
}

/** `?category=&sport=` of the article lists: null = no filter; a value outside the catalogue → 400. */
export function readClassFilters(
  params: URLSearchParams
): { ok: true; category: ArticleCategory | null; sport: SportSlug | null } | { ok: false; response: Failure } {
  const category = params.get('category') || null;
  if (category !== null && !isArticleCategory(category)) {
    return { ok: false, response: fail('Invalid category', 400, { field: 'category' }) };
  }
  const sport = params.get('sport') || null;
  if (sport !== null && !isSportSlug(sport)) {
    return { ok: false, response: fail('Invalid sport', 400, { field: 'sport' }) };
  }
  return { ok: true, category, sport };
}
