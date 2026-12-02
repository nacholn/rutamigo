import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as importArticles } from '@/app/api/webadmin/articles/import/route';
import { GET as publicList } from '@/app/api/public/articles/route';
import { GET as privateList } from '@/app/api/private/articles/route';
import { GET as adminList } from '@/app/api/webadmin/articles/route';
import { downloadImage, isAllowedImageUrl } from '@/lib/article-import';
import { parseArticleInput } from '@/lib/articles';
import { query } from '@/lib/db';
import { addArticleImage } from '@/lib/articles';
import { deleteLocalImagesQuietly, processAndSaveImage } from '@/lib/local-images';
import { makeRequest, noParams, USER_ID } from '../../helpers';

const { passThrough } = vi.hoisted(() => ({
  passThrough:
    (handler: (req: unknown, ctx: { params: Record<string, string> }) => unknown) =>
    async (req: unknown, ctx?: { params?: Promise<Record<string, string>> }) =>
      handler(req, { params: (await ctx?.params) ?? {} }),
}));
vi.mock('@/lib/db', () => {
  const query = vi.fn();
  return { query, withTransaction: vi.fn((fn: (client: unknown) => unknown) => fn({ query })) };
});
vi.mock('@/lib/middleware/withAuth', () => ({ withAuth: passThrough }));
vi.mock('@/lib/middleware/withAdmin', () => ({ withAdmin: passThrough }));
vi.mock('@/lib/local-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-images')>()),
  processAndSaveImage: vi.fn(),
  deleteLocalImagesQuietly: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/articles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/articles')>()),
  addArticleImage: vi.fn().mockResolvedValue(undefined),
}));

const mockedQuery = vi.mocked(query);
const NEW_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PHOTO = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Penalara.jpg/1600px-Penalara.jpg';
const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;

/** SQL seen, and slugs that "already exist". */
let sqls: { sql: string; params: unknown[] }[] = [];
let taken: string[] = [];

function db() {
  mockedQuery.mockImplementation((async (sql: string, params: unknown[] = []) => {
    sqls.push({ sql, params });
    if (/FROM profiles WHERE user_id/.test(sql)) return rows([{ id: 'profile-1' }]);
    if (/FROM article_translations\s+WHERE \(locale, slug\) IN/.test(sql)) {
      const slugs = params[1] as string[];
      return rows(slugs.some((s) => taken.includes(s)) ? [{}] : []);
    }
    if (/INSERT INTO articles/.test(sql)) return rows([{ id: NEW_ID }]);
    if (/SELECT status FROM articles WHERE id = \$1 FOR UPDATE/.test(sql)) return rows([{ status: 'draft' }]);
    if (/SELECT slug FROM article_translations/.test(sql)) return rows([]);
    return rows([]);
  }) as never);
}

const item = (slug: string, overrides: Record<string, unknown> = {}) => ({
  category: 'competition',
  sports: ['trail'],
  publishedAt: '2026-10-18T09:00:00Z',
  translations: [
    { locale: 'es', slug, title: `Título ${slug}`, excerpt: 'Resumen', bodyMd: 'Texto\n\nFuente: [FMM](https://fmm.es)' },
    { locale: 'en', slug: `${slug}-en`, title: `Title ${slug}`, bodyMd: 'Text' },
  ],
  ...overrides,
});

const post = (body: unknown) =>
  importArticles(makeRequest('/api/webadmin/articles/import', { method: 'POST', body, userId: USER_ID }), noParams);

const okImage = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(new Uint8Array(64), { status: 200, headers: { 'content-length': '64' } }))
  );

beforeEach(() => {
  vi.clearAllMocks();
  sqls = [];
  taken = [];
  db();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(processAndSaveImage).mockResolvedValue(`articles/${NEW_ID}/img-0123456789abcdef`);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseArticleInput · classification', () => {
  it('accepts sports and a category, and rejects unknown or repeated ones', () => {
    const parsed = parseArticleInput({ sports: ['trail', 'running'], category: 'club', coverCredit: ' Ana · CC BY 4.0 ' }, false);
    expect(parsed).toMatchObject({ ok: true, value: { sports: ['trail', 'running'], category: 'club', coverCredit: 'Ana · CC BY 4.0' } });
    expect(parseArticleInput({ sports: ['padel'] }, false)).toMatchObject({ ok: false, field: 'sports' });
    expect(parseArticleInput({ sports: ['trail', 'trail'] }, false)).toMatchObject({ ok: false, field: 'sports' });
    expect(parseArticleInput({ category: 'gossip' }, false)).toMatchObject({ ok: false, field: 'category' });
    expect(parseArticleInput({ coverCredit: 'x'.repeat(301) }, false)).toMatchObject({ ok: false, field: 'coverCredit' });
  });
});

describe('list filters', () => {
  it('filters the public list by category and sport, keeping the general ones', async () => {
    const res = await publicList(makeRequest('/api/public/articles?locale=es&category=competition&sport=trail'));
    expect(res.status).toBe(200);
    const list = sqls.find((q) => /ORDER BY a\.published_at DESC/.test(q.sql))!;
    expect(list.sql).toContain('a.category = $2');
    expect(list.sql).toMatch(/s\.sport = \$3\)\s+OR NOT EXISTS/);
    expect(list.params).toEqual(expect.arrayContaining(['competition', 'trail']));
  });

  it('answers 400 for a sport or category outside the catalogue', async () => {
    expect((await publicList(makeRequest('/api/public/articles?sport=padel'))).status).toBe(400);
    const res = await adminList(makeRequest('/api/webadmin/articles?category=x', { userId: USER_ID }), noParams);
    expect(await res.json()).toMatchObject({ details: { field: 'category' } });
  });

  it('shows «Novedades» for the viewer’s sports', async () => {
    await privateList(makeRequest('/api/private/articles?locale=es', { userId: USER_ID }), noParams);
    const list = sqls.find((q) => /ORDER BY a\.published_at DESC/.test(q.sql))!;
    expect(list.sql).toContain('profile_sports');
    expect(list.params).toContain(USER_ID);
  });
});

describe('image hosts', () => {
  it('only downloads https photos from Wikimedia', async () => {
    expect(isAllowedImageUrl(PHOTO)).toBe(true);
    for (const url of [
      'http://upload.wikimedia.org/x.jpg',
      'https://upload.wikimedia.org:8443/x.jpg',
      'https://evil.example/x.jpg',
      'https://upload.wikimedia.org.evil.example/x.jpg',
      'https://user:pw@upload.wikimedia.org/x.jpg',
      'file:///etc/passwd',
    ]) {
      expect(isAllowedImageUrl(url)).toBe(false);
    }
    await expect(downloadImage('http://169.254.169.254/latest')).rejects.toThrow(/not allowed/);
  });

  it('refuses redirects and photos over the size cap', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('x', { headers: { 'content-length': String(20 * 1024 * 1024) } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(downloadImage(PHOTO)).rejects.toThrow(/too large/);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  });
});

describe('POST /api/webadmin/articles/import', () => {
  it('checks the file with dryRun without writing anything', async () => {
    taken = ['ya-existe'];
    const res = await post({
      version: 1,
      dryRun: true,
      items: [item('nueva'), item('ya-existe'), item('mala', { sports: ['padel'] })],
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toEqual({
      dryRun: true,
      items: [
        { index: 0, key: 'nueva', title: 'Título nueva', status: 'valid' },
        { index: 1, key: 'ya-existe', title: 'Título ya-existe', status: 'skipped', reason: 'exists' },
        { index: 2, key: 'mala', title: 'Título mala', status: 'failed', reason: 'invalid', field: 'sports' },
      ],
    });
    expect(sqls.some((q) => /INSERT|UPDATE|DELETE/.test(q.sql))).toBe(false);
  });

  it('creates drafts with their sports, category and cover credit, and downloads the photo', async () => {
    okImage();
    const res = await post({ version: 1, items: [item('campeonato', { cover: { url: PHOTO, credit: 'Ana · CC BY-SA 4.0 · Wikimedia Commons' } })] });
    const { data } = await res.json();
    expect(data.items).toEqual([{ index: 0, key: 'campeonato', title: 'Título campeonato', status: 'created', id: NEW_ID }]);
    const update = sqls.find((q) => /UPDATE articles SET\s+type/.test(q.sql))!;
    expect(update.params).toEqual(
      expect.arrayContaining(['draft', '2026-10-18T09:00:00.000Z', 'competition', 'Ana · CC BY-SA 4.0 · Wikimedia Commons'])
    );
    expect(sqls.find((q) => /INSERT INTO article_sports/.test(q.sql))?.params).toEqual([NEW_ID, ['trail']]);
    expect(processAndSaveImage).toHaveBeenCalledWith(expect.any(Buffer), 'articles', NEW_ID);
    expect(addArticleImage).toHaveBeenCalledWith(NEW_ID, `articles/${NEW_ID}/img-0123456789abcdef`, true);
  });

  it('keeps the draft without cover or credit when the photo cannot be downloaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('gone', { status: 404 })));
    const { data } = await (await post({ version: 1, items: [item('sin-foto', { cover: { url: PHOTO, credit: 'Ana' } })] })).json();
    expect(data.items[0]).toMatchObject({ status: 'created', reason: 'image' });
    expect(sqls.some((q) => /UPDATE articles SET cover_credit = NULL/.test(q.sql))).toBe(true);
    expect(deleteLocalImagesQuietly).not.toHaveBeenCalled();
  });

  it('reports a failing item and goes on with the rest', async () => {
    let inserts = 0;
    const base = mockedQuery.getMockImplementation()!;
    mockedQuery.mockImplementation((async (sql: string, params: unknown[]) => {
      if (/INSERT INTO articles/.test(sql) && inserts++ === 0) throw new Error('boom');
      return base(sql, params);
    }) as never);
    const { data } = await (await post({ version: 1, items: [item('falla'), item('entra')] })).json();
    expect(data.items.map((r: { status: string }) => r.status)).toEqual(['failed', 'created']);
    expect(data.items[0].reason).toBe('error');
  });

  it('rejects a foreign photo host, repeated slugs in the file and a wrong file', async () => {
    const { data } = await (
      await post({
        version: 1,
        dryRun: true,
        items: [item('a', { cover: { url: 'https://evil.example/x.jpg', credit: 'x' } }), item('b'), item('b')],
      })
    ).json();
    expect(data.items.map((r: { status: string; field?: string }) => [r.status, r.field])).toEqual([
      ['failed', 'cover.url'],
      ['valid', undefined],
      ['failed', 'slug'],
    ]);
    expect((await post({ version: 2, items: [item('a')] })).status).toBe(400);
    expect((await post({ version: 1, items: [] })).status).toBe(400);
    expect((await post({ version: 1, items: [item('a', { removeLocales: ['en'] })] })).status).toBe(200);
    expect((await post({ version: 1, items: [], extra: true })).status).toBe(400);
  });
});
