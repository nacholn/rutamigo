import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as publicList } from '@/app/api/public/articles/route';
import { GET as publicDetail } from '@/app/api/public/articles/[locale]/[slug]/route';
import { GET as publicSitemap } from '@/app/api/public/articles/sitemap/route';
import { GET as privateList } from '@/app/api/private/articles/route';
import { GET as adminList, POST as adminCreate } from '@/app/api/webadmin/articles/route';
import {
  DELETE as adminDelete,
  GET as adminGet,
  PATCH as adminPatch,
} from '@/app/api/webadmin/articles/[id]/route';
import {
  DELETE as imageDelete,
  PATCH as imageCover,
  POST as imageUpload,
} from '@/app/api/webadmin/articles/[id]/images/route';
import { POST as preview } from '@/app/api/webadmin/articles/preview/route';
import { POST as translate } from '@/app/api/webadmin/articles/translate/route';
import { query } from '@/lib/db';
import { deleteLocalImagesQuietly, processAndSaveImage } from '@/lib/local-images';
import { makeRequest, noParams, routeParams, USER_ID } from '../../helpers';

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

const mockedQuery = vi.mocked(query);
const ARTICLE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const IMAGE = `articles/${ARTICLE_ID}/abc-0123456789abcdef`;
const NOW = '2026-11-20T10:00:00.000Z';

const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;
type Answer = unknown[] | Error | ((params: unknown[]) => unknown[]);
/** Answers each query by the first pattern its SQL matches; unmatched SQL fails loudly. */
function db(routes: Array<[RegExp, Answer]>) {
  mockedQuery.mockImplementation((async (sql: string, params: unknown[] = []) => {
    const match = routes.find(([pattern]) => pattern.test(sql));
    if (!match) throw new Error(`Unexpected SQL in test: ${sql.slice(0, 140)}`);
    const answer = match[1];
    if (answer instanceof Error) throw answer;
    return rows(typeof answer === 'function' ? answer(params) : answer);
  }) as never);
}

const publicRow = (overrides: Record<string, unknown> = {}) => ({
  id: ARTICLE_ID,
  type: 'news',
  locale: 'es',
  slug: 'guia-derramas',
  title: 'Guía de derramas',
  excerpt: 'Qué son',
  body_md: 'palabra '.repeat(400),
  cover_image_path_base: IMAGE,
  cover_alt: 'Fachada',
  published_at: NOW,
  ...overrides,
});

const adminRow = (overrides: Record<string, unknown> = {}) => ({
  id: ARTICLE_ID,
  type: 'news',
  status: 'draft',
  published_at: null,
  cover_image_path_base: null,
  show_in_private: true,
  title: 'Guía de derramas',
  locales: ['es'],
  created_at: NOW,
  updated_at: NOW,
  ...overrides,
});
const translationRow = (overrides: Record<string, unknown> = {}) => ({
  locale: 'es',
  slug: 'guia-derramas',
  title: 'Guía de derramas',
  excerpt: '',
  body_md: 'Texto',
  meta_title: null,
  meta_description: null,
  cover_alt: null,
  updated_at: NOW,
  ...overrides,
});
/** Every query getAdminArticle runs. */
const adminDetail = (
  row = adminRow(),
  translations = [translationRow()]
): Array<[RegExp, Answer]> => [
  [/FROM articles a WHERE a\.id = \$1/, [row]],
  [/FROM article_translations WHERE article_id = \$1 ORDER BY locale/, translations],
  [/SELECT image_path_base FROM article_images WHERE article_id = \$1 ORDER BY/, []],
];
/** Every statement saveArticle may run, recorded. */
let writes: { sql: string; params: unknown[] }[] = [];
const saveStatements = (status = 'draft'): Array<[RegExp, Answer]> => [
  [/SELECT status FROM articles WHERE id = \$1 FOR UPDATE/, [{ status }]],
  [/SELECT slug FROM article_translations/, []],
  [
    /^\s*(UPDATE articles|INSERT INTO article_translations|DELETE FROM article_slug_redirects|INSERT INTO article_slug_redirects|DELETE FROM article_translations|DELETE FROM article_sports|INSERT INTO article_sports)/,
    (params) => {
      writes.push({ sql: '', params });
      return [];
    },
  ],
];

const adminReq = (url: string, method = 'GET', body?: unknown) =>
  makeRequest(url, { method, body, userId: USER_ID });

beforeEach(() => {
  vi.clearAllMocks();
  mockedQuery.mockReset();
  writes = [];
});

// ---------------------------------------------------------------------------------------------

describe('GET /api/public/articles', () => {
  it('lists published articles of a locale and type, with reading time and cache', async () => {
    let listParams: unknown[] = [];
    db([
      [
        /ORDER BY a\.published_at DESC\s+LIMIT/,
        (params) => {
          listParams = params;
          return [publicRow()];
        },
      ],
      [/SELECT COUNT\(\*\) AS total/, [{ total: '1' }]],
    ]);
    const res = await publicList(makeRequest('/api/public/articles?locale=en&type=news'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('s-maxage=600');
    const { data } = await res.json();
    expect(Object.keys(data).sort()).toEqual(['items', 'limit', 'offset', 'total']);
    expect(data).toMatchObject({ total: 1 });
    expect(data.items[0]).toMatchObject({
      slug: 'guia-derramas',
      readingMinutes: 2,
      coverImage: IMAGE,
    });
    expect(data.items[0]).not.toHaveProperty('body_md');
    expect(listParams).toEqual(['en', 'news', 12, 0]);
  });

  it('falls back to Spanish and rejects an unknown type', async () => {
    let listParams: unknown[] = [];
    db([
      [/ORDER BY a\.published_at DESC/, (params) => ((listParams = params), [])],
      [/SELECT COUNT/, [{ total: '0' }]],
    ]);
    await publicList(makeRequest('/api/public/articles?locale=fr'));
    expect(listParams[0]).toBe('es');
    expect((await publicList(makeRequest('/api/public/articles?type=blog'))).status).toBe(400);
  });

  it('only shows published articles whose date has come', async () => {
    let sql = '';
    mockedQuery.mockImplementation((async (text: string) => {
      sql ||= text;
      return rows(/COUNT/.test(text) ? [{ total: '0' }] : []);
    }) as never);
    await publicList(makeRequest('/api/public/articles'));
    expect(sql).toContain("a.status = 'published' AND a.published_at <= NOW()");
  });
});

describe('GET /api/public/articles/[locale]/[slug]', () => {
  const get = (locale: string, slug: string) =>
    publicDetail(
      makeRequest(`/api/public/articles/${locale}/${slug}`),
      { params: Promise.resolve({ locale, slug }) }
    );

  it('answers the article with its slugs per language', async () => {
    db([
      [
        /t\.locale = \$1 AND t\.slug = \$2/,
        [
          {
            ...publicRow(),
            body_html: '<p>Hola</p>',
            meta_title: null,
            meta_description: 'Desc',
            updated_at: NOW,
            alternates: { es: 'guia-derramas', en: 'special-levies', fr: 'x' },
          },
        ],
      ],
    ]);
    const { data } = await (await get('es', 'guia-derramas')).json();
    expect(data.kind).toBe('article');
    expect(data.article).toMatchObject({
      bodyHtml: '<p>Hola</p>',
      metaDescription: 'Desc',
      alternates: { es: 'guia-derramas', en: 'special-levies' },
    });
    expect(data.article.alternates).not.toHaveProperty('fr');
  });

  it('points an old slug to the current one', async () => {
    db([
      [/t\.locale = \$1 AND t\.slug = \$2/, []],
      [/FROM article_slug_redirects r/, [{ type: 'news', slug: 'guia-derramas' }]],
    ]);
    expect((await (await get('es', 'derramas-viejo')).json()).data).toEqual({
      kind: 'redirect',
      type: 'news',
      slug: 'guia-derramas',
    });
  });

  it('answers 404 for drafts, unknown slugs and bad input without querying', async () => {
    db([
      [/t\.locale = \$1 AND t\.slug = \$2/, []],
      [/FROM article_slug_redirects r/, []],
    ]);
    expect((await get('es', 'no-existe')).status).toBe(404);
    mockedQuery.mockClear();
    expect((await get('fr', 'hola')).status).toBe(404);
    expect((await get('es', 'Mal Slug')).status).toBe(404);
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('GET /api/public/articles/sitemap', () => {
  it('lists every published article with its slugs', async () => {
    db([
      [/json_object_agg/, [{ type: 'news', updated_at: NOW, alternates: { es: 'a', en: 'b' } }]],
    ]);
    const { data } = await (await publicSitemap()).json();
    expect(data).toEqual([{ type: 'news', updatedAt: NOW, alternates: { es: 'a', en: 'b' } }]);
  });
});

describe('GET /api/private/articles', () => {
  it('only lists the ones marked for the private area', async () => {
    let sql = '';
    mockedQuery.mockImplementation((async (text: string) => {
      if (/ORDER BY a\.published_at DESC/.test(text)) sql = text;
      return rows(/COUNT/.test(text) ? [{ total: '1' }] : [publicRow()]);
    }) as never);
    const res = await privateList(
      makeRequest('/api/private/articles?locale=es&limit=3', { userId: USER_ID }),
      noParams
    );
    expect(res.status).toBe(200);
    expect(sql).toContain('a.show_in_private');
    expect(mockedQuery.mock.calls.some(([, p]) => (p as unknown[] | undefined)?.includes(3))).toBe(
      true
    );
  });
});

// ---------------------------------------------------------------------------------------------

describe('webadmin articles', () => {
  it('lists with filters', async () => {
    let params: unknown[] = [];
    db([
      [/ORDER BY a\.updated_at DESC/, (p) => ((params = p), [adminRow()])],
      [/SELECT COUNT\(\*\) AS total FROM articles a/, [{ total: '1' }]],
    ]);
    const res = await adminList(
      adminReq('/api/webadmin/articles?type=news&status=draft&search=50%'),
      noParams
    );
    const { data } = await res.json();
    expect(data.items[0]).toMatchObject({ title: 'Guía de derramas', locales: ['es'] });
    expect(params).toEqual(['news', 'draft', '%50\\%%', 25, 0]);
    expect((await adminList(adminReq('/api/webadmin/articles?status=x'), noParams)).status).toBe(
      400
    );
  });

  it('creates a draft with its author and translation, and answers 201', async () => {
    db([
      [/SELECT id FROM profiles WHERE user_id/, [{ id: 'pppppppp-pppp-4ppp-8ppp-pppppppppppp' }]],
      [/INSERT INTO articles \(type, author_profile_id\)/, [{ id: ARTICLE_ID }]],
      ...saveStatements(),
      ...adminDetail(),
    ]);
    const res = await adminCreate(
      adminReq('/api/webadmin/articles', 'POST', {
        type: 'news',
        translations: [{ locale: 'es', title: 'Guía de derramas', bodyMd: 'Texto' }],
      }),
      noParams
    );
    expect(res.status).toBe(201);
    // The editor only needs the new id to open it.
    expect((await res.json()).data).toEqual({ id: ARTICLE_ID });
    expect(writes.some((w) => w.params.includes('guia-de-derramas'))).toBe(true);
  });

  it('refuses to publish without text, and a taken slug with 409', async () => {
    const create = (body: unknown) =>
      adminCreate(adminReq('/api/webadmin/articles', 'POST', body), noParams);
    const empty = await create({
      type: 'news',
      status: 'published',
      translations: [{ locale: 'es', title: 'Solo título' }],
    });
    expect(empty.status).toBe(400);
    expect((await empty.json()).details).toEqual({ field: 'status', code: 'empty' });

    db([
      [/SELECT id FROM profiles/, [{ id: null }]],
      [/INSERT INTO articles \(type/, [{ id: ARTICLE_ID }]],
      [/SELECT status FROM articles/, [{ status: 'draft' }]],
      [/SELECT slug FROM article_translations/, []],
      [/INSERT INTO article_translations/, Object.assign(new Error('dup'), { code: '23505' })],
      [/./, []],
    ]);
    const taken = await create({
      type: 'news',
      translations: [{ locale: 'es', title: 'Repetido' }],
    });
    expect(taken.status).toBe(409);
    expect((await taken.json()).details).toEqual({ field: 'slug', code: 'taken' });
  });

  it('gets one article, and 404 for unknown or malformed ids', async () => {
    db(
      adminDetail(adminRow(), [translationRow(), translationRow({ locale: 'en', slug: 'levies' })])
    );
    const res = await adminGet(
      adminReq(`/api/webadmin/articles/${ARTICLE_ID}`),
      routeParams({ id: ARTICLE_ID })
    );
    expect((await res.json()).data.translations.map((t: { locale: string }) => t.locale)).toEqual([
      'es',
      'en',
    ]);
    expect(
      (await adminGet(adminReq('/api/webadmin/articles/x'), routeParams({ id: 'x' }))).status
    ).toBe(404);
  });

  it('publishes an article whose stored translation has text', async () => {
    db([...saveStatements('draft'), ...adminDetail()]);
    const res = await adminPatch(
      adminReq(`/api/webadmin/articles/${ARTICLE_ID}`, 'PATCH', { status: 'published' }),
      routeParams({ id: ARTICLE_ID })
    );
    expect(res.status).toBe(200);
    expect(writes.some((w) => w.params.includes('published'))).toBe(true);
  });

  it('refuses to publish when removing the only translation', async () => {
    db(adminDetail());
    const res = await adminPatch(
      adminReq(`/api/webadmin/articles/${ARTICLE_ID}`, 'PATCH', {
        status: 'published',
        removeLocales: ['es'],
      }),
      routeParams({ id: ARTICLE_ID })
    );
    expect(res.status).toBe(400);
  });

  it('deletes it with its image files', async () => {
    db([
      [
        /SELECT image_path_base FROM article_images WHERE article_id = \$1$/,
        [{ image_path_base: IMAGE }],
      ],
      [/DELETE FROM articles WHERE id/, [{}]],
    ]);
    const res = await adminDelete(
      adminReq(`/api/webadmin/articles/${ARTICLE_ID}`, 'DELETE'),
      routeParams({ id: ARTICLE_ID })
    );
    expect(res.status).toBe(200);
    expect(deleteLocalImagesQuietly).toHaveBeenCalledWith([IMAGE]);
  });

  it('renders a preview exactly as it will be saved', async () => {
    const res = await preview(
      adminReq('/api/webadmin/articles/preview', 'POST', { bodyMd: '## Hola' }),
      noParams
    );
    expect((await res.json()).data).toEqual({ html: '<h2>Hola</h2>' });
    expect(
      (await preview(adminReq('/api/webadmin/articles/preview', 'POST', {}), noParams)).status
    ).toBe(400);
  });
});

describe('webadmin article images', () => {
  const upload = (fields: Record<string, string | Blob>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    const req = new Request(`http://localhost/api/webadmin/articles/${ARTICLE_ID}/images`, {
      method: 'POST',
      body: form,
    });
    return imageUpload(req as never, routeParams({ id: ARTICLE_ID }));
  };

  it('stores an uploaded cover in the articles folder', async () => {
    vi.mocked(processAndSaveImage).mockResolvedValueOnce(IMAGE);
    let coverParams: unknown[] = [];
    db([
      [/SELECT 1 FROM articles WHERE id/, [{}]],
      [/INSERT INTO article_images/, []],
      [/UPDATE articles SET cover_image_path_base/, (p) => ((coverParams = p), [])],
    ]);
    const res = await upload({ image: new Blob(['x'], { type: 'image/jpeg' }), cover: 'true' });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual({ pathBase: IMAGE });
    expect(processAndSaveImage).toHaveBeenCalledWith(expect.any(Buffer), 'articles', ARTICLE_ID);
    expect(coverParams).toEqual([ARTICLE_ID, IMAGE]);
  });

  it('asks for a file', async () => {
    expect((await upload({})).status).toBe(400);
  });

  it('sets the cover only to one of its own images', async () => {
    const patch = (cover: unknown) =>
      imageCover(
        adminReq(`/api/webadmin/articles/${ARTICLE_ID}/images`, 'PATCH', { cover }),
        routeParams({ id: ARTICLE_ID })
      );
    db([
      [/SELECT 1 FROM articles WHERE id/, [{}]],
      [/SELECT 1 FROM article_images/, []],
    ]);
    expect((await patch(IMAGE)).status).toBe(404);
    expect((await patch('../../etc/passwd')).status).toBe(400);
  });

  it('deletes one image and its files', async () => {
    db([
      [/DELETE FROM article_images/, [{}]],
      [/UPDATE articles SET cover_image_path_base = NULL/, []],
    ]);
    const res = await imageDelete(
      adminReq(
        `/api/webadmin/articles/${ARTICLE_ID}/images?path=${encodeURIComponent(IMAGE)}`,
        'DELETE'
      ),
      routeParams({ id: ARTICLE_ID })
    );
    expect(res.status).toBe(200);
    expect(deleteLocalImagesQuietly).toHaveBeenCalledWith([IMAGE]);
  });
});

describe('POST /api/webadmin/articles/translate', () => {
  const fetchMock = vi.fn();
  const call = (body: unknown) => translate(adminReq('/api/webadmin/articles/translate', 'POST', body), noParams);

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.DEEPL_API_KEY;
    delete process.env.GOOGLE_TRANSLATE_API_KEY;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('validates languages and fields before calling any service', async () => {
    expect((await call({ from: 'es', to: 'es', fields: { title: 'Hola' } })).status).toBe(400);
    expect((await call({ from: 'fr', to: 'en', fields: { title: 'Hola' } })).status).toBe(400);
    expect((await call({ from: 'es', to: 'en', fields: { slug: 'x' } })).status).toBe(400);
    expect((await call({ from: 'es', to: 'en', fields: { title: 3 } })).status).toBe(400);
    expect((await call({ from: 'es', to: 'en', fields: { title: '  ' } })).status).toBe(400);
    expect((await call({ from: 'es', to: 'en', fields: {}, extra: 1 })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 503 when no translation key is configured', async () => {
    const res = await call({ from: 'es', to: 'en', fields: { title: 'Hola' } });
    expect(res.status).toBe(503);
    expect((await res.json()).details).toEqual({ code: 'translation_unavailable' });
  });

  it('answers 502 when the service fails', async () => {
    process.env.DEEPL_API_KEY = 'k:fx';
    fetchMock.mockResolvedValue(new Response('down', { status: 503 }));
    const res = await call({ from: 'es', to: 'en', fields: { title: 'Hola' } });
    expect(res.status).toBe(502);
    expect((await res.json()).details).toEqual({ code: 'translation_failed' });
  });

  it('returns the translated fields and a slug, without saving anything', async () => {
    process.env.DEEPL_API_KEY = 'k:fx';
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ translations: [{ text: 'Trail news' }, { text: 'Hello' }] }))
    );
    const res = await call({ from: 'es', to: 'en', fields: { title: 'Noticias de trail', bodyMd: 'Hola' } });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      provider: 'deepl',
      slug: 'trail-news',
      fields: { title: 'Trail news', bodyMd: 'Hello' },
    });
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});
