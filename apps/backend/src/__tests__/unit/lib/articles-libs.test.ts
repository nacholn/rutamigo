import { describe, expect, it, vi } from 'vitest';
import { articlePath, isArticleSlug, readingMinutes, slugify } from '@rutamigo/config';
import { markdownToHtml, renderMarkdown } from '@/lib/markdown';
import { canPublish, parseArticleInput, saveArticle } from '@/lib/articles';
import type { Queryable } from '@/lib/db';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));

describe('slugs and paths', () => {
  it('folds accents and ñ, and keeps only letters, digits and hyphens', () => {
    expect(slugify('Guía de derramas: ¿quién paga?')).toBe('guia-de-derramas-quien-paga');
    expect(slugify('  Año nuevo, LPH 2026  ')).toBe('ano-nuevo-lph-2026');
    expect(isArticleSlug('guia-de-derramas')).toBe(true);
    expect(isArticleSlug('Guia')).toBe(false);
    expect(isArticleSlug('a--b')).toBe(false);
  });

  it('cuts long slugs at a word boundary', () => {
    const slug = slugify('palabra '.repeat(40));
    expect(slug.length).toBeLessThanOrEqual(120);
    expect(slug.endsWith('-')).toBe(false);
    expect(isArticleSlug(slug)).toBe(true);
  });

  it('translates the section of the URL', () => {
    expect(articlePath('es', 'news', 'quedada')).toBe('/es/noticias/quedada');
    expect(articlePath('en', 'news')).toBe('/en/news');
    expect(articlePath('es', 'news')).toBe('/es/noticias');
  });

  it('estimates the reading time', () => {
    expect(readingMinutes('hola')).toBe(1);
    expect(readingMinutes('palabra '.repeat(1000))).toBe(5);
  });
});

describe('markdown', () => {
  it('renders the editor subset', () => {
    const html = renderMarkdown(
      [
        '# Título',
        '## Qué es una derrama',
        'Texto con **negrita**, *cursiva* y `código`.',
        'Segunda línea',
        '',
        '- uno',
        '- dos',
        '',
        '1. primero',
        '',
        '> Una cita',
        '',
        '---',
        '[Ley](https://www.boe.es "BOE") y [grupos](/es/groups)',
        '![Fachada](/uploads/images/articles/x_768.webp)',
      ].join('\n')
    );
    expect(html).toContain('<h2>Título</h2>');
    expect(html).toContain('<h2>Qué es una derrama</h2>');
    expect(html).toContain(
      '<p>Texto con <strong>negrita</strong>, <em>cursiva</em> y <code>código</code>.<br>Segunda línea</p>'
    );
    expect(html).toContain('<ul><li>uno</li><li>dos</li></ul>');
    expect(html).toContain('<ol><li>primero</li></ol>');
    expect(html).toContain('<blockquote><p>Una cita</p></blockquote>');
    expect(html).toContain('<hr>');
    expect(html).toContain(
      '<a href="https://www.boe.es" rel="noopener noreferrer" target="_blank" title="BOE">Ley</a>'
    );
    expect(html).toContain('<a href="/es/groups">grupos</a>');
    expect(html).toContain(
      '<img loading="lazy" src="/uploads/images/articles/x_768.webp" alt="Fachada">'
    );
  });

  it('keeps code blocks verbatim and escaped', () => {
    expect(markdownToHtml('```\n<b>**no**</b>\n```')).toBe(
      '<pre><code>&lt;b&gt;**no**&lt;/b&gt;</code></pre>'
    );
  });

  it('never lets HTML, scripts or dangerous URLs through', () => {
    const html = renderMarkdown(
      [
        '<script>alert(1)</script>',
        '<img src=x onerror=alert(1)>',
        '[clic](javascript:alert(1))',
        '![x](data:image/svg+xml;base64,AAAA)',
        '[otra](//evil.example)',
      ].join('\n\n')
    );
    expect(html).not.toMatch(/<script|<img[^>]*onerror|javascript:|data:|\/\/evil/);
    expect(html).toContain('<a href="#">clic</a>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('parseArticleInput', () => {
  const translation = { locale: 'es', title: 'Guía de derramas', bodyMd: 'Texto' };

  it('needs a type to create and derives the slug from the title', () => {
    expect(parseArticleInput({}, true)).toMatchObject({ ok: false, field: 'type' });
    const parsed = parseArticleInput({ type: 'news', translations: [translation] }, true);
    expect(parsed).toMatchObject({
      ok: true,
      value: {
        type: 'news',
        translations: [{ locale: 'es', slug: 'guia-de-derramas', excerpt: '', metaTitle: null }],
      },
    });
  });

  it('normalises a typed slug and strips tags from plain fields', () => {
    const parsed = parseArticleInput(
      {
        translations: [
          { ...translation, slug: 'Mi URL Ñandú', excerpt: '<b>Resumen</b>', metaTitle: '' },
        ],
      },
      false
    );
    expect(parsed.ok && parsed.value.translations[0]).toMatchObject({
      slug: 'mi-url-nandu',
      excerpt: 'Resumen',
      metaTitle: null,
    });
  });

  it('rejects bad values with the field that failed', () => {
    const run = (body: Record<string, unknown>) => parseArticleInput(body, false);
    expect(run({ status: 'live' })).toMatchObject({ field: 'status' });
    expect(run({ publishedAt: 'ayer' })).toMatchObject({ field: 'publishedAt' });
    expect(run({ showInPrivate: 'yes' })).toMatchObject({ field: 'showInPrivate' });
    expect(run({ translations: [{ ...translation, locale: 'fr' }] })).toMatchObject({
      field: 'translations.0.locale',
    });
    expect(run({ translations: [{ ...translation, title: '' }] })).toMatchObject({
      field: 'translations.0.title',
    });
    expect(
      run({ translations: [{ ...translation, metaDescription: 'x'.repeat(171) }] })
    ).toMatchObject({
      field: 'translations.0.metaDescription',
    });
    expect(run({ translations: [translation, translation] })).toMatchObject({
      field: 'translations.1.locale',
    });
    expect(run({ translations: [translation], removeLocales: ['es'] })).toMatchObject({
      field: 'removeLocales',
    });
  });

  it('publishing needs a translation with a title and text', () => {
    expect(canPublish([{ title: 'T', bodyMd: '' }])).toBe(false);
    expect(canPublish([{ title: 'T', bodyMd: 'Texto' }])).toBe(true);
  });
});

describe('saveArticle', () => {
  /** A fake transaction client that records every statement. */
  function client(status: 'draft' | 'published', oldSlug?: string) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const db: Queryable = {
      query: (async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (/SELECT status FROM articles/.test(sql)) return { rows: [{ status }], rowCount: 1 };
        if (/SELECT slug FROM article_translations/.test(sql)) {
          return { rows: oldSlug ? [{ slug: oldSlug }] : [], rowCount: oldSlug ? 1 : 0 };
        }
        return { rows: [], rowCount: 1 };
      }) as Queryable['query'],
    };
    return { db, calls };
  }
  const edit = (slug: string) => {
    const parsed = parseArticleInput(
      { translations: [{ locale: 'es', title: 'T', slug, bodyMd: '**hola**' }] },
      false
    );
    if (!parsed.ok) throw new Error('bad input');
    return parsed.value;
  };

  it('keeps the old slug of a published article as a redirect and stores rendered HTML', async () => {
    const { db, calls } = client('published', 'viejo');
    await saveArticle(db, 'id-1', edit('nuevo'));
    const redirect = calls.find((c) => /INSERT INTO article_slug_redirects/.test(c.sql));
    expect(redirect?.params).toEqual(['es', 'viejo', 'id-1']);
    const upsert = calls.find((c) => /INSERT INTO article_translations/.test(c.sql));
    expect(upsert?.params.slice(2, 3)).toEqual(['nuevo']);
    expect(upsert?.params[6]).toBe('<p><strong>hola</strong></p>');
    expect(
      calls.some((c) =>
        /published_at = NOW\(\) WHERE id = \$1 AND published_at IS NULL/.test(c.sql)
      )
    ).toBe(true);
  });

  it('does not create redirects for drafts', async () => {
    const { db, calls } = client('draft', 'viejo');
    await saveArticle(db, 'id-1', edit('nuevo'));
    expect(calls.some((c) => /INSERT INTO article_slug_redirects/.test(c.sql))).toBe(false);
  });
});
