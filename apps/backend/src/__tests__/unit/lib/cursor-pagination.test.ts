import { describe, expect, it } from 'vitest';
import {
  cursorTimestampSql,
  decodeCursor,
  encodeCursor,
  parseCursorParams,
  toCursorPage,
} from '@/lib/pagination';
import { USER_ID } from '../../helpers';

const T = '2026-11-27T10:15:30.123456Z';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('encodeCursor / decodeCursor', () => {
  it('round-trips a timestamp and a text key, opaque and URL-safe', () => {
    const cursor = encodeCursor({ k: T, id: USER_ID });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor)).toEqual({ k: T, id: USER_ID });

    const text = encodeCursor({ k: 'Ána Pérez/?&', id: USER_ID });
    expect(decodeCursor(text, 'text')).toEqual({ k: 'Ána Pérez/?&', id: USER_ID });
  });

  it('rejects garbage, wrong shapes, bad ids and bad timestamps', () => {
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor('not a cursor!')).toBeNull();
    expect(decodeCursor('bm90IGpzb24')).toBeNull(); // "not json"
    expect(decodeCursor(b64([T, USER_ID]))).toBeNull();
    expect(decodeCursor(b64({ k: T }))).toBeNull();
    expect(decodeCursor(b64({ k: T, id: 'x' }))).toBeNull();
    expect(decodeCursor(b64({ k: 5, id: USER_ID }), 'text')).toBeNull();
    expect(decodeCursor(b64({ k: '', id: USER_ID }), 'text')).toBeNull();
    expect(decodeCursor(b64({ k: 'Ana', id: USER_ID }), 'timestamp')).toBeNull();
    expect(decodeCursor(b64({ k: "2026-11-27'; DROP TABLE x;--", id: USER_ID }))).toBeNull();
    expect(decodeCursor(b64({ k: '2026-13-45T99:99:99Z', id: USER_ID }))).toBeNull();
    expect(decodeCursor('a'.repeat(600))).toBeNull();
  });
});

describe('parseCursorParams', () => {
  const parse = (qs: string, kind?: 'timestamp' | 'text') =>
    parseCursorParams(new URLSearchParams(qs), kind ? { kind } : undefined);

  it('defaults to 20 and clamps to 50', () => {
    expect(parse('')).toEqual({ limit: 20, cursor: null });
    expect(parse('limit=5')).toEqual({ limit: 5, cursor: null });
    expect(parse('limit=500')).toEqual({ limit: 50, cursor: null });
    expect(parse('limit=-1&cursor=')).toEqual({ limit: 20, cursor: null });
  });

  it('decodes the cursor of the right kind and answers null for an invalid one', () => {
    const cursor = encodeCursor({ k: T, id: USER_ID });
    expect(parse(`cursor=${cursor}`)).toEqual({ limit: 20, cursor: { k: T, id: USER_ID } });
    expect(parse('cursor=nope')).toBeNull();
    expect(parse(`cursor=${encodeCursor({ k: 'Ana', id: USER_ID })}`)).toBeNull();
    expect(parse(`cursor=${encodeCursor({ k: 'Ana', id: USER_ID })}`, 'text')).not.toBeNull();
  });
});

describe('sort tag (`s`)', () => {
  it('is only encoded when present, so default-sort cursors are unchanged', () => {
    expect(encodeCursor({ k: 'Ana', id: USER_ID })).toBe(b64({ k: 'Ana', id: USER_ID }));
    const tagged = encodeCursor({ k: '12:Ana', id: USER_ID, s: 'members' });
    expect(decodeCursor(tagged, 'text')).toEqual({ k: '12:Ana', id: USER_ID, s: 'members' });
  });

  it('rejects a malformed tag', () => {
    expect(decodeCursor(b64({ k: 'Ana', id: USER_ID, s: 5 }), 'text')).toBeNull();
    expect(decodeCursor(b64({ k: 'Ana', id: USER_ID, s: 'DROP TABLE' }), 'text')).toBeNull();
  });

  it('parseCursorParams only accepts the cursor of the requested sort', () => {
    const tagged = encodeCursor({ k: '12:Ana', id: USER_ID, s: 'members' });
    const plain = encodeCursor({ k: 'Ana', id: USER_ID });
    const params = (cursor: string) => new URLSearchParams({ cursor });
    expect(parseCursorParams(params(tagged), { kind: 'text', sort: 'members' })?.cursor).toEqual({
      k: '12:Ana',
      id: USER_ID,
      s: 'members',
    });
    expect(parseCursorParams(params(plain), { kind: 'text', sort: 'members' })).toBeNull();
    expect(parseCursorParams(params(tagged), { kind: 'text' })).toBeNull();
    expect(parseCursorParams(params(plain), { kind: 'text' })?.cursor).toEqual({ k: 'Ana', id: USER_ID });
  });
});

describe('toCursorPage', () => {
  const rows = [1, 2, 3].map((n) => ({ n, id: USER_ID }));
  const page = (limit: number) =>
    toCursorPage(rows, limit, (r) => r.n, (r) => ({ k: String(r.n), id: r.id }));

  it('uses the extra row only to know there is more; the cursor points at the last item', () => {
    const first = page(2);
    expect(first.items).toEqual([1, 2]);
    expect(decodeCursor(first.nextCursor!, 'text')).toEqual({ k: '2', id: USER_ID });
  });

  it('has no next cursor on the last page', () => {
    expect(page(3)).toEqual({ items: [1, 2, 3], nextCursor: null });
    expect(page(10).nextCursor).toBeNull();
  });
});

it('renders cursor timestamps in UTC with microseconds', () => {
  expect(cursorTimestampSql('fr.created_at')).toBe(
    `to_char(fr.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
  );
});
