import type { CursorPage } from '@rutamigo/config';
import { isUuid } from './validation';

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

/**
 * Parses `limit` / `offset` query params. Invalid or negative values fall back to the
 * defaults and `limit` is clamped to 1..maxLimit, so callers cannot request unbounded lists.
 */
export function parsePagination(
  searchParams: URLSearchParams,
  { defaultLimit = DEFAULT_PAGE_LIMIT, maxLimit = MAX_PAGE_LIMIT } = {}
): { limit: number; offset: number } {
  const rawLimit = parseInt(searchParams.get('limit') ?? '', 10);
  const rawOffset = parseInt(searchParams.get('offset') ?? '', 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  return { limit, offset };
}

// ── Keyset (cursor) pagination ──────────────────────────────────────────────────


export const DEFAULT_CURSOR_LIMIT = 20;
export const MAX_CURSOR_LIMIT = 50;

/**
 * Position after the last item of a page: its sort key (`k`) and its id as tie-breaker.
 * `k` is an ISO timestamp for date-sorted lists or a text value (e.g. a name) otherwise.
 */
export interface Cursor {
  k: string;
  id: string;
}

/** What the sort key of a list is, so a tampered cursor cannot reach SQL as a bad cast. */
export type CursorKind = 'timestamp' | 'text';

/** ISO 8601 in UTC with up to microseconds, as `cursorTimestampSql` produces it. */
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const MAX_CURSOR_LENGTH = 512;
const MAX_KEY_LENGTH = 200;

/**
 * SQL expression that renders a timestamptz column as the cursor key: UTC with microseconds.
 * A JS Date would drop the microseconds and the next page would repeat or skip rows.
 */
export const cursorTimestampSql = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ k: cursor.k, id: cursor.id }), 'utf8').toString('base64url');
}

/** The cursor, or null when it is malformed, tampered or of the wrong kind. */
export function decodeCursor(raw: string, kind: CursorKind = 'timestamp'): Cursor | null {
  if (!raw || raw.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { k, id } = value as Record<string, unknown>;
  if (typeof k !== 'string' || k.length === 0 || k.length > MAX_KEY_LENGTH) return null;
  if (!isUuid(id)) return null;
  if (kind === 'timestamp' && (!ISO_TIMESTAMP_RE.test(k) || Number.isNaN(Date.parse(k)))) {
    return null;
  }
  return { k, id };
}

export interface CursorParams {
  limit: number;
  cursor: Cursor | null;
}

/**
 * Parses `limit` and `cursor`. An invalid `limit` falls back to the default (clamped to
 * 1..maxLimit); an invalid `cursor` returns null so the route answers 400 (`invalidCursor()`).
 */
export function parseCursorParams(
  searchParams: URLSearchParams,
  {
    defaultLimit = DEFAULT_CURSOR_LIMIT,
    maxLimit = MAX_CURSOR_LIMIT,
    kind = 'timestamp' as CursorKind,
  } = {}
): CursorParams | null {
  const rawLimit = parseInt(searchParams.get('limit') ?? '', 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const rawCursor = searchParams.get('cursor');
  if (rawCursor === null || rawCursor === '') return { limit, cursor: null };
  const cursor = decodeCursor(rawCursor, kind);
  return cursor ? { limit, cursor } : null;
}

/**
 * Builds the page from rows fetched with `LIMIT limit + 1`: the extra row only says there is
 * a next page, and the cursor points at the last row that is returned.
 */
export function toCursorPage<R, T>(
  rows: R[],
  limit: number,
  toItem: (row: R) => T,
  cursorOf: (row: R) => Cursor
): CursorPage<T> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: pageRows.map(toItem),
    nextCursor: hasMore ? encodeCursor(cursorOf(pageRows[pageRows.length - 1])) : null,
  };
}
