import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminArticleDetail, TranslateArticleResult } from '@rutamigo/config';
import { ArticleEditor } from '@/components/articles/ArticleEditor';
import { uploadArticleImage } from '@/components/articles/ArticleImages';
import { applyMarkdown } from '@/components/articles/MarkdownField';
import { seoChecklist, snippet } from '@/lib/article-seo';
import {
  applyTranslation,
  articleErrorMessage,
  buildArticlePatch,
  emptyDraft,
  statusView,
  toDrafts,
  translatableFields,
  webUrl,
} from '@/lib/articles';
import { calls, expectOnlyWebadminCalls, fail, mockFetch, ok, route, signIn } from './group-fixtures';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/articles/a1',
}));

const ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const article = (overrides: Partial<AdminArticleDetail> = {}): AdminArticleDetail => ({
  id: ID,
  type: 'news',
  status: 'draft',
  publishedAt: null,
  coverImage: null,
  coverCredit: null,
  showInPrivate: true,
  category: 'general',
  sports: [],
  images: [],
  translations: [
    {
      locale: 'es',
      slug: 'quedada-en-la-sierra',
      title: 'Quedada en la sierra',
      excerpt: 'Salimos el sábado',
      bodyMd: '## Plan\n\nNos vemos a las 9.',
      metaTitle: null,
      metaDescription: null,
      coverAlt: null,
    },
  ],
  ...overrides,
});

const translated: TranslateArticleResult = {
  provider: 'deepl',
  slug: 'mountain-meetup',
  fields: { title: 'Mountain meetup', excerpt: "We're off on Saturday", bodyMd: '## Plan\n\nSee you at 9.' },
};

beforeEach(() => {
  vi.restoreAllMocks();
  signIn();
});

afterEach(() => {
  expectOnlyWebadminCalls();
});

describe('applyMarkdown', () => {
  it('wraps the selection for inline actions and prefixes lines for blocks', () => {
    expect(applyMarkdown('hola mundo', 0, 4, 'bold')).toEqual({ text: '**hola** mundo', start: 2, end: 6 });
    expect(applyMarkdown('uno\ndos', 0, 7, 'ol').text).toBe('1. uno\n2. dos');
    expect(applyMarkdown('## viejo', 0, 0, 'h3').text).toBe('### viejo');
    expect(applyMarkdown('', 0, 0, 'link').text).toBe('[texto del enlace](/es/groups)');
  });
});

describe('SEO checklist', () => {
  it('uses the SEO fields over the visible ones and counts what is done', () => {
    expect(snippet({ title: 'T', metaTitle: 'Meta', metaDescription: '', excerpt: 'E' })).toEqual({ title: 'Meta', description: 'E' });
    const checks = seoChecklist({
      title: 'Quedada de trail en la sierra de Guadarrama',
      metaTitle: '',
      metaDescription: '',
      excerpt: 'x'.repeat(130),
      bodyMd: `## Plan\n\n${'palabra '.repeat(310)} [grupos](/es/groups)`,
      hasCover: true,
      coverAlt: 'Corredores en la sierra',
      translated: false,
    });
    expect(checks.filter((c) => !c.ok).map((c) => c.id)).toEqual(['translated']);
    expect(checks.find((c) => c.id === 'links')?.label).toContain('Rutamigo');
  });
});

describe('editor helpers', () => {
  it('builds the PATCH with every draft and the removed languages', () => {
    const a = article({
      translations: [...article().translations, { ...article().translations[0], locale: 'en', slug: 'x' }],
    });
    const drafts = toDrafts(a);
    delete drafts.en;
    const form = { publishedAt: '', showInPrivate: false, category: 'competition' as const, sports: ['trail' as const], coverCredit: '  ' };
    const patch = buildArticlePatch(a, form, drafts, 'published');
    expect(patch).toMatchObject({
      status: 'published',
      publishedAt: null,
      showInPrivate: false,
      category: 'competition',
      sports: ['trail'],
      coverCredit: null,
      removeLocales: ['en'],
    });
    expect(patch.translations).toEqual([
      expect.objectContaining({ locale: 'es', slug: 'quedada-en-la-sierra', metaTitle: null }),
    ]);
  });

  it('sends only texts with content to translate', () => {
    expect(translatableFields({ ...emptyDraft(), title: 'Hola', bodyMd: '  ' })).toEqual({ title: 'Hola' });
  });

  it('fills a new draft with the translation and its slug, but keeps a slug typed by hand', () => {
    expect(applyTranslation(undefined, translated)).toMatchObject({
      title: 'Mountain meetup',
      slug: 'mountain-meetup',
      metaTitle: '',
    });
    const existing = { ...emptyDraft(), slug: 'my-slug', slugTouched: true, coverAlt: 'Runners' };
    expect(applyTranslation(existing, translated)).toMatchObject({ slug: 'my-slug', coverAlt: 'Runners', title: 'Mountain meetup' });
  });

  it('tells scheduled from published', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    expect(statusView({ status: 'draft', publishedAt: null }, now)).toBe('draft');
    expect(statusView({ status: 'published', publishedAt: '2026-12-05T10:00:00Z' }, now)).toBe('scheduled');
    expect(statusView({ status: 'published', publishedAt: '2026-11-05T10:00:00Z' }, now)).toBe('published');
  });

  it('derives the public web from the admin host', () => {
    expect(webUrl({ protocol: 'https:', hostname: 'admin.rutamigo.com' })).toBe('https://rutamigo.com');
    expect(webUrl({ protocol: 'https:', hostname: 'admin-pre.rutamigo.com' })).toBe('https://pre.rutamigo.com');
    expect(webUrl({ protocol: 'http:', hostname: 'localhost' })).toBe('http://localhost:3000');
  });

  it('explains errors in Spanish', () => {
    expect(articleErrorMessage({ error: 'x', status: 409, details: { field: 'slug', code: 'taken' } })).toMatch(/URL/);
    expect(articleErrorMessage({ error: 'x', status: 503, details: { code: 'translation_unavailable' } })).toMatch(/DEEPL_API_KEY/);
  });
});

describe('image upload', () => {
  it('sends the photo as FormData `image` without forcing a JSON content type', async () => {
    const fetchMock = mockFetch(route('POST', /articles\/.+\/images$/, () => ok({ pathBase: `articles/${ID}/a1-0123456789abcdef` }, 201)));
    const file = new File([new Uint8Array(8)], 'foto.jpg', { type: 'image/jpeg' });
    expect(await uploadArticleImage(ID, file, true)).toBe(`articles/${ID}/a1-0123456789abcdef`);
    const [, init] = fetchMock.mock.calls[0];
    const form = init!.body as FormData;
    expect(form.get('image')).toBeInstanceOf(File);
    expect(form.get('cover')).toBe('true');
    expect(new Headers(init!.headers).get('Content-Type')).toBeNull();
  });
});

describe('ArticleEditor · translate', () => {
  const renderEditor = (a = article()) => render(<ArticleEditor article={a} onChange={vi.fn()} onReload={vi.fn()} />);

  it('translates the Spanish version into a new English draft, without saving', async () => {
    const fetchMock = mockFetch(route('POST', /articles\/translate$/, () => ok(translated)));
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: /Inglés/ }));
    fireEvent.click(screen.getByTestId('translate-button'));
    expect(await screen.findByDisplayValue('Mountain meetup')).toBeInTheDocument();
    expect(screen.getByDisplayValue('mountain-meetup')).toBeInTheDocument();
    const sent = calls(fetchMock);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      url: '/api/webadmin/articles/translate',
      body: {
        from: 'es',
        to: 'en',
        fields: { title: 'Quedada en la sierra', excerpt: 'Salimos el sábado', bodyMd: '## Plan\n\nNos vemos a las 9.' },
      },
    });
    // Saving is a separate step: the button is now enabled.
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('asks before replacing an English version that already has text', async () => {
    const fetchMock = mockFetch(route('POST', /articles\/translate$/, () => ok(translated)));
    renderEditor(
      article({
        translations: [...article().translations, { ...article().translations[0], locale: 'en', slug: 'old', title: 'Old title' }],
      })
    );
    fireEvent.click(screen.getByRole('tab', { name: /Inglés/ }));
    fireEvent.click(screen.getByTestId('translate-button'));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Traducir' }));
    expect(await screen.findByDisplayValue('Mountain meetup')).toBeInTheDocument();
    // An existing (possibly published) URL is never changed by the translation.
    expect(screen.getByDisplayValue('old')).toBeInTheDocument();
  });

  it('keeps the draft and explains when translation is not configured', async () => {
    mockFetch(route('POST', /articles\/translate$/, () => fail('Translation is not configured', 503, { code: 'translation_unavailable' })));
    renderEditor();
    fireEvent.click(screen.getByRole('tab', { name: /Inglés/ }));
    fireEvent.click(screen.getByTestId('translate-button'));
    await waitFor(() => expect(screen.getByTestId('translate-button')).not.toHaveAttribute('aria-busy'));
    expect(screen.queryByDisplayValue('Mountain meetup')).toBeNull();
    expect(screen.getByText(/no tiene versión en inglés/)).toBeInTheDocument();
  });
});
