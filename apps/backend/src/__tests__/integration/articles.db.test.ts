import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * News articles end to end on a real PostgreSQL (migrations applied): create + translate, publish,
 * public read with the slugs per language, renamed slug → redirect, scheduled = hidden, the
 * private "Novedades" filter, sitemap and delete. Skipped unless ARTICLES_DB_URL is set, e.g.
 * (PowerShell):
 *   $env:ARTICLES_DB_URL='postgres://postgres:postgres@localhost:5434/rutamigo_db'; npx vitest run src/__tests__/integration
 * Every article it creates is deleted afterwards (slugs carry a random suffix).
 */
const DB_URL = process.env.ARTICLES_DB_URL;
const TAG = randomUUID().slice(0, 8);

type Db = typeof import('@/lib/db');
type Articles = typeof import('@/lib/articles');
let db: Db;
let articles: Articles;
const created: string[] = [];

async function create(body: Record<string, unknown>): Promise<string> {
  const parsed = articles.parseArticleInput({ type: 'news', ...body }, true);
  if (!parsed.ok) throw new Error(parsed.error);
  const id = await db.withTransaction(async (client) => {
    const newId = await articles.insertArticle(client, null, 'news');
    await articles.saveArticle(client, newId, parsed.value);
    return newId;
  });
  created.push(id);
  return id;
}

async function save(id: string, body: Record<string, unknown>) {
  const parsed = articles.parseArticleInput(body, false);
  if (!parsed.ok) throw new Error(parsed.error);
  await db.withTransaction((client) => articles.saveArticle(client, id, parsed.value));
}

describe.skipIf(!DB_URL)('articles on PostgreSQL', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL;
    db = await import('@/lib/db');
    articles = await import('@/lib/articles');
  });

  afterAll(async () => {
    if (!db) return;
    for (const id of created) await db.query('DELETE FROM articles WHERE id = $1', [id]);
    await db.closeDbPool();
  });

  it('publishes a translated article, renames a slug with a redirect and deletes it', async () => {
    const es = `quedada-${TAG}`;
    const en = `meetup-${TAG}`;
    const id = await create({
      status: 'published',
      translations: [
        { locale: 'es', slug: es, title: 'Quedada', bodyMd: '## Hola\n\n**Texto**' },
        { locale: 'en', slug: en, title: 'Meetup', bodyMd: 'Text' },
      ],
    });

    const found = await articles.findPublishedArticle('es', es);
    expect(found?.kind).toBe('article');
    if (found?.kind !== 'article') return;
    expect(found.article).toMatchObject({ id, bodyHtml: '<h2>Hola</h2>\n<p><strong>Texto</strong></p>', alternates: { es, en } });

    // Renaming a published slug keeps the old one as a redirect.
    await save(id, { translations: [{ locale: 'es', slug: `${es}-nueva`, title: 'Quedada', bodyMd: 'x' }] });
    expect(await articles.findPublishedArticle('es', es)).toEqual({ kind: 'redirect', type: 'news', slug: `${es}-nueva` });

    const list = await articles.listPublishedArticles({ locale: 'en', limit: 50, offset: 0 });
    expect(list.items.some((a) => a.id === id)).toBe(true);
    const privateList = await articles.listPublishedArticles({ locale: 'en', privateOnly: true, limit: 50, offset: 0 });
    expect(privateList.items.some((a) => a.id === id)).toBe(true);
    expect((await articles.listArticleSitemap()).some((e) => e.alternates.en === en)).toBe(true);

    const admin = await articles.getAdminArticle(id);
    expect(admin?.translations.map((t) => t.locale)).toEqual(['en', 'es']);

    expect(await articles.deleteArticle(id)).toEqual([]);
    expect(await articles.findPublishedArticle('en', en)).toBeNull();
  });

  it('hides drafts, scheduled articles and the ones not marked for Novedades', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const scheduled = await create({
      status: 'published',
      translations: [{ locale: 'es', slug: `programada-${TAG}`, title: 'Programada', bodyMd: 'x' }],
    });
    await save(scheduled, { publishedAt: future });
    await create({ translations: [{ locale: 'es', slug: `borrador-${TAG}`, title: 'Borrador', bodyMd: 'x' }] });
    const hidden = await create({
      status: 'published',
      translations: [{ locale: 'es', slug: `oculta-${TAG}`, title: 'Oculta', bodyMd: 'x' }],
    });
    await save(hidden, { showInPrivate: false });

    expect(await articles.findPublishedArticle('es', `programada-${TAG}`)).toBeNull();
    expect(await articles.findPublishedArticle('es', `borrador-${TAG}`)).toBeNull();
    expect(await articles.findPublishedArticle('es', `oculta-${TAG}`)).not.toBeNull();
    const privateList = await articles.listPublishedArticles({ locale: 'es', privateOnly: true, limit: 50, offset: 0 });
    expect(privateList.items.some((a) => a.id === hidden)).toBe(false);
  });

  it('stores sports, category and credit, and filters by sport keeping the general ones', async () => {
    const trail = await create({
      status: 'published',
      category: 'competition',
      sports: ['trail'],
      coverCredit: 'Ana · CC BY 4.0',
      translations: [{ locale: 'es', slug: `trail-${TAG}`, title: 'Trail', bodyMd: 'x' }],
    });
    const general = await create({
      status: 'published',
      translations: [{ locale: 'es', slug: `general-${TAG}`, title: 'General', bodyMd: 'x' }],
    });
    const cycling = await create({
      status: 'published',
      sports: ['cycling'],
      translations: [{ locale: 'es', slug: `ciclismo-${TAG}`, title: 'Ciclismo', bodyMd: 'x' }],
    });

    const found = await articles.findPublishedArticle('es', `trail-${TAG}`);
    expect(found).toMatchObject({ article: { category: 'competition', sports: ['trail'], coverCredit: 'Ana · CC BY 4.0' } });

    const ids = async (filters: { sport?: 'trail'; category?: 'competition' }) =>
      (await articles.listPublishedArticles({ locale: 'es', ...filters, limit: 50, offset: 0 })).items.map((a) => a.id);
    const byTrail = await ids({ sport: 'trail' });
    expect(byTrail).toEqual(expect.arrayContaining([trail, general]));
    expect(byTrail).not.toContain(cycling);
    expect(await ids({ category: 'competition' })).toEqual(expect.arrayContaining([trail]));
    expect(await ids({ category: 'competition' })).not.toContain(general);

    await save(trail, { sports: [] });
    expect((await articles.getAdminArticle(trail))?.sports).toEqual([]);
  });

  it('imports a file once: the second run skips what already exists', async () => {
    const { checkBundle, importArticleBundle } = await import('@/lib/article-import');
    const bundle = {
      version: 1,
      items: [
        {
          category: 'event',
          sports: ['running'],
          translations: [
            { locale: 'es', slug: `importada-${TAG}`, title: 'Importada', bodyMd: 'x' },
            { locale: 'en', slug: `imported-${TAG}`, title: 'Imported', bodyMd: 'x' },
          ],
        },
      ],
    };
    const check = checkBundle(bundle);
    if (!check.ok) throw new Error(check.error);
    const first = await importArticleBundle(check, { dryRun: false, authorProfileId: null });
    expect(first.items[0]).toMatchObject({ status: 'created' });
    created.push(first.items[0].id!);
    const again = await importArticleBundle(check, { dryRun: true, authorProfileId: null });
    expect(again.items[0]).toMatchObject({ status: 'skipped', reason: 'exists' });
    expect(await articles.getAdminArticle(first.items[0].id!)).toMatchObject({
      status: 'draft',
      category: 'event',
      sports: ['running'],
    });
  });

  it('refuses a slug already used in the same language', async () => {
    await create({ translations: [{ locale: 'es', slug: `repetida-${TAG}`, title: 'A', bodyMd: 'x' }] });
    await expect(create({ translations: [{ locale: 'es', slug: `repetida-${TAG}`, title: 'B', bodyMd: 'x' }] })).rejects.toMatchObject({
      code: '23505',
    });
  });
});
