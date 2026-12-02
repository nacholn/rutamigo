import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminArticleDetail, ArticleImportResult } from '@rutamigo/config';
import ImportArticlesPage from '@/app/articles/import/page';
import { ArticleEditor } from '@/components/articles/ArticleEditor';
import { importReason, parseImportFile, sportsLabel, toggleSport } from '@/lib/articles';
import { SPORT_LABEL } from '@/lib/groups';
import { calls, expectOnlyWebadminCalls, mockFetch, ok, route, signIn } from './group-fixtures';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/articles/import',
}));

const ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PHOTO = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/P.jpg/1600px-P.jpg';

const bundle = {
  version: 1,
  items: [
    {
      category: 'competition',
      sports: ['trail'],
      publishedAt: '2026-10-18T09:00:00Z',
      cover: { url: PHOTO, credit: 'Ana · CC BY-SA 4.0 · Wikimedia Commons' },
      translations: [{ locale: 'es', slug: 'campeonato-trail', title: 'Campeonato de trail', bodyMd: 'x' }],
    },
    {
      translations: [{ locale: 'es', slug: 'ya-estaba', title: 'Ya estaba', bodyMd: 'x' }],
    },
  ],
};

const report = (dryRun: boolean): ArticleImportResult => ({
  dryRun,
  items: [
    dryRun
      ? { index: 0, key: 'campeonato-trail', title: 'Campeonato de trail', status: 'valid' }
      : { index: 0, key: 'campeonato-trail', title: 'Campeonato de trail', status: 'created', id: ID },
    { index: 1, key: 'ya-estaba', title: 'Ya estaba', status: 'skipped', reason: 'exists' },
  ],
});

beforeEach(() => {
  vi.restoreAllMocks();
  signIn();
});

afterEach(() => {
  expectOnlyWebadminCalls();
});

describe('import helpers', () => {
  it('reads only files with the import format', () => {
    expect(parseImportFile(JSON.stringify(bundle))).toMatchObject({ ok: true, bundle: { version: 1 } });
    expect(parseImportFile('{nope')).toEqual({ ok: false, error: 'El fichero no es un JSON válido.' });
    expect(parseImportFile(JSON.stringify({ version: 2, items: [{}] }))).toMatchObject({ ok: false });
    expect(parseImportFile(JSON.stringify({ version: 1, items: [] }))).toMatchObject({ ok: false });
  });

  it('explains every row and names the sports', () => {
    expect(importReason({ index: 0, key: 'a', title: 'A', status: 'failed', reason: 'invalid', field: 'cover.url' })).toMatch(
      /cover\.url/
    );
    expect(importReason({ index: 0, key: 'a', title: 'A', status: 'created' })).toBeNull();
    expect(sportsLabel([], SPORT_LABEL)).toBe('Todos los deportes');
    expect(sportsLabel(['trail', 'cycling'], SPORT_LABEL)).toBe('Trail · Ciclismo');
    expect(toggleSport(['cycling'], 'running', ['running', 'trail', 'trekking', 'cycling'])).toEqual(['running', 'cycling']);
    expect(toggleSport(['running', 'cycling'], 'running', ['running', 'trail', 'trekking', 'cycling'])).toEqual(['cycling']);
  });
});

describe('ImportArticlesPage', () => {
  it('checks the file first without writing, then imports it', async () => {
    const fetchMock = mockFetch(
      route('POST', /articles\/import$/, (_url, init) =>
        ok(report((JSON.parse(String(init?.body)) as { dryRun: boolean }).dryRun))
      )
    );
    render(<ImportArticlesPage />);
    const file = new File([JSON.stringify(bundle)], 'madrid.json', { type: 'application/json' });
    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [file] } });

    expect(await screen.findByText('Comprobado: 1 de 2 se crearán.')).toBeInTheDocument();
    expect(screen.getAllByTestId('import-row')).toHaveLength(2);
    expect(screen.getByText('Ya existe')).toBeInTheDocument();
    expect(screen.getByText('Competición')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 noticia' }));
    expect(await screen.findByRole('link', { name: 'Campeonato de trail' })).toHaveAttribute('href', `/articles/${ID}`);

    const sent = calls(fetchMock);
    expect(sent.map((c) => (c.body as { dryRun: boolean }).dryRun)).toEqual([true, false]);
    expect(sent[0]).toMatchObject({ url: '/api/webadmin/articles/import', body: { version: 1, items: bundle.items } });
  });

  it('does not call the backend with a file that is not an import', async () => {
    const fetchMock = mockFetch();
    render(<ImportArticlesPage />);
    const file = new File(['[1,2]'], 'otra.json', { type: 'application/json' });
    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('otra.json')).toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('ArticleEditor · classification', () => {
  it('saves the category, the sports and the cover credit', async () => {
    const article: AdminArticleDetail = {
      id: ID,
      type: 'news',
      status: 'draft',
      publishedAt: null,
      coverImage: `articles/${ID}/a1-0123456789abcdef`,
      coverCredit: null,
      showInPrivate: true,
      category: 'general',
      sports: [],
      images: [`articles/${ID}/a1-0123456789abcdef`],
      translations: [
        { locale: 'es', slug: 'x', title: 'X', excerpt: '', bodyMd: 'y', metaTitle: null, metaDescription: null, coverAlt: null },
      ],
    };
    const fetchMock = mockFetch(route('PATCH', /articles\/[^/]+$/, () => ok({ ...article, category: 'club', sports: ['trail'] })));
    render(<ArticleEditor article={article} onChange={vi.fn()} onReload={vi.fn()} />);

    expect(screen.getByText(/Ninguno: noticia general/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'club' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trail' }));
    expect(screen.getByRole('button', { name: 'Trail' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByLabelText('Crédito de la portada'), { target: { value: 'Ana · CC BY 4.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(calls(fetchMock)[0].body).toMatchObject({ category: 'club', sports: ['trail'], coverCredit: 'Ana · CC BY 4.0' });
  });
});
