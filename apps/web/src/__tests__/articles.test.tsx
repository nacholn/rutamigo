import { render, screen, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleSummary } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi } from '@/lib/api';
import {
  getArticle,
  getArticles,
  listHref,
  localePaths,
  parseArticleFilters,
  parsePage,
  sectionPaths,
} from '@/lib/articles-api';
import { CONTENT_PATHNAMES, pausedLocaleRedirect } from '@/lib/content-pathnames';
import { buildRss } from '@/lib/rss';
import { articleLd, breadcrumbLd } from '@/lib/structured-data';
import { ArticleCard } from '@/components/articles/ArticleCard';
import { NewsTeaser } from '@/app/[locale]/private/_explore/NewsTeaser';
import sitemap from '@/app/sitemap';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const api = vi.mocked(privateApi);
const fetchMock = vi.fn();

const article = (overrides: Partial<ArticleSummary> = {}): ArticleSummary => ({
  id: 'a1',
  type: 'news',
  locale: 'es',
  slug: 'quedada-en-la-sierra',
  title: 'Quedada en la sierra',
  excerpt: 'Salimos el sábado',
  coverImage: null,
  coverAlt: null,
  publishedAt: '2026-11-20T10:00:00.000Z',
  readingMinutes: 3,
  category: 'general',
  sports: [],
  ...overrides,
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es}>
    {children}
  </NextIntlClientProvider>
);

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: 'x' }), { status });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('URLs', () => {
  it('translates the news section in Spanish only', () => {
    expect(CONTENT_PATHNAMES['/news']).toEqual({ es: '/noticias', en: '/news' });
    expect(CONTENT_PATHNAMES['/news/[slug]']).toEqual({ es: '/noticias/[slug]', en: '/news/[slug]' });
    expect(sectionPaths('news')).toEqual({ es: '/es/noticias', en: '/en/news' });
  });

  it('points each language to its own slug, or to the list when there is no translation', () => {
    expect(localePaths('news', { es: 'quedada', en: 'meetup' })).toEqual({
      es: '/es/noticias/quedada',
      en: '/en/news/meetup',
    });
    expect(localePaths('news', { es: 'quedada' })).toEqual({ es: '/es/noticias/quedada', en: '/en/news' });
  });

  it('redirects the paused French locale to English, keeping the path', () => {
    expect(pausedLocaleRedirect('/fr')).toBe('/en');
    expect(pausedLocaleRedirect('/fr/groups/trail-vigo')).toBe('/en/groups/trail-vigo');
    expect(pausedLocaleRedirect('/es/groups')).toBeNull();
    expect(pausedLocaleRedirect('/en')).toBeNull();
    expect(pausedLocaleRedirect('/francia')).toBeNull();
  });

  it('reads ?page= defensively', () => {
    expect(parsePage(undefined)).toBe(1);
    expect(parsePage('0')).toBe(1);
    expect(parsePage('abc')).toBe(1);
    expect(parsePage('3')).toBe(3);
  });
});

describe('ArticleCard', () => {
  it('is one link to the translated URL with date and reading time', () => {
    render(<ArticleCard article={article()} />, { wrapper });
    expect(screen.getByRole('link', { name: 'Quedada en la sierra' })).toHaveAttribute(
      'href',
      '/es/noticias/quedada-en-la-sierra'
    );
    expect(screen.getByText(/3 min de lectura/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument();
  });

  it('uses the English section for English articles', () => {
    render(<ArticleCard article={article({ locale: 'en', slug: 'mountain-meetup' })} headingLevel="h3" compact />, {
      wrapper,
    });
    expect(screen.getByRole('link')).toHaveAttribute('href', '/en/news/mountain-meetup');
    expect(screen.getByRole('heading', { level: 3 })).toBeInTheDocument();
  });
});

describe('NewsTeaser (private home)', () => {
  it('lists the latest news marked for the private area, with a link to all', async () => {
    api.mockResolvedValue({ ok: true, data: { items: [article()], total: 1, limit: 3, offset: 0 } } as never);
    render(<NewsTeaser />, { wrapper });
    expect(await screen.findByTestId('news-teaser')).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/api/private/articles?locale=es&limit=3');
    expect(screen.getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/es/noticias');
  });

  it('renders nothing when there are no news', async () => {
    api.mockResolvedValue({ ok: true, data: { items: [], total: 0, limit: 3, offset: 0 } } as never);
    const { container } = render(<NewsTeaser />, { wrapper });
    await vi.waitFor(() => expect(api).toHaveBeenCalled());
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('offers a retry when loading fails', async () => {
    api.mockResolvedValueOnce({ ok: false, status: 500, error: 'x' } as never);
    api.mockResolvedValueOnce({ ok: true, data: { items: [article()], total: 1, limit: 3, offset: 0 } } as never);
    render(<NewsTeaser />, { wrapper });
    fireEvent.click(await screen.findByRole('button'));
    expect(await screen.findByTestId('news-teaser')).toBeInTheDocument();
  });
});

describe('articles-api (server)', () => {
  it('a 404 is "no article", any other failure throws (never cache a false 404)', async () => {
    fetchMock.mockResolvedValueOnce(json(null, 404));
    expect(await getArticle('es', 'nope')).toBeNull();
    fetchMock.mockResolvedValueOnce(json(null, 500));
    await expect(getArticle('es', 'x')).rejects.toThrow();
  });

  it('a list failure degrades to an empty page', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await getArticles('en', 'news', 2)).toEqual({ items: [], total: 0, limit: 12, offset: 12 });
  });
});

describe('SEO', () => {
  it('builds an escaped RSS feed', () => {
    const xml = buildRss({
      locale: 'es',
      title: 'Rutamigo · Noticias',
      description: 'd',
      items: [article({ title: 'Trail & <ruta>', excerpt: '"hola"' })],
    });
    expect(xml).toContain('<title>Trail &amp; &lt;ruta&gt;</title>');
    expect(xml).toContain('/es/noticias/quedada-en-la-sierra</link>');
    expect(xml).toContain('<description>&quot;hola&quot;</description>');
    expect(xml).toContain('<language>es</language>');
  });

  it('describes news as NewsArticle with a breadcrumb', () => {
    const ld = articleLd({
      type: 'news',
      headline: 'H',
      description: 'D',
      path: '/es/noticias/h',
      locale: 'es',
      publishedAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-21T10:00:00.000Z',
    });
    expect(ld).toMatchObject({ '@type': 'NewsArticle', inLanguage: 'es', dateModified: '2026-11-21T10:00:00.000Z' });
    expect(ld).not.toHaveProperty('image');
    expect(breadcrumbLd([{ name: 'Inicio', path: '/es' }]).itemListElement[0]).toMatchObject({ position: 1 });
  });

  it('lists every article translation in the sitemap with hreflang and x-default, and no French', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('/api/public/articles/sitemap')
        ? json([{ type: 'news', updatedAt: '2026-11-21T10:00:00.000Z', alternates: { es: 'quedada', en: 'meetup' } }])
        : String(url).includes('/api/public/groups/cities')
          ? json([{ id: '28134', slug: 'san-sebastian-de-los-reyes', name: 'San Sebastián de los Reyes', provinceCode: '28', provinceName: 'Madrid', latitude: 40.55, longitude: -3.62, groupCount: 2 }])
          : json({ meetups: [], groups: [], routes: [] })
    );
    const entries = await sitemap();
    const es = entries.find((e) => e.url.endsWith('/es/noticias/quedada'));
    expect(es?.alternates?.languages).toMatchObject({
      en: expect.stringMatching(/\/en\/news\/meetup$/),
      'x-default': expect.stringMatching(/\/es\/noticias\/quedada$/),
    });
    expect(entries.some((e) => e.url.endsWith('/en/news'))).toBe(true);
    // Landings of each category and sport, and the city directory, in both languages.
    const competition = entries.find((e) => e.url.endsWith('/es/noticias/competiciones'));
    expect(competition?.alternates?.languages).toMatchObject({ en: expect.stringMatching(/\/en\/news\/races$/) });
    expect(entries.some((e) => e.url.endsWith('/en/news/hiking'))).toBe(true);
    expect(entries.some((e) => e.url.endsWith('/es/grupos/ciudades'))).toBe(true);
    expect(entries.some((e) => e.url.endsWith('/es/grupos/ciudades/san-sebastian-de-los-reyes'))).toBe(true);
    expect(entries.some((e) => e.url.endsWith('/en/groups/cities/san-sebastian-de-los-reyes'))).toBe(true);
    expect(entries.some((e) => e.url.includes('/fr'))).toBe(false);
  });
});

describe('classification (sports and category)', () => {
  it('reads ?sport= and ?category= defensively and keeps them in the list links', () => {
    expect(parseArticleFilters({ sport: 'trail', category: 'competition' })).toEqual({ sport: 'trail', category: 'competition' });
    expect(parseArticleFilters({ sport: 'padel', category: '<x>' })).toEqual({ sport: null, category: null });
    expect(listHref('/es/noticias', { sport: 'trail', category: null }, 2)).toBe('/es/noticias?sport=trail&page=2');
    expect(listHref('/es/noticias', { sport: null, category: 'club' })).toBe('/es/noticias?category=club');
    expect(listHref('/es/noticias', { sport: null, category: null }, 1)).toBe('/es/noticias');
  });

  it('asks the API for the filtered list', async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [], total: 0, limit: 12, offset: 0 }));
    await getArticles('es', 'news', 1, 12, { sport: 'cycling', category: 'event' });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('category=event');
    expect(url).toContain('sport=cycling');
  });

  it('shows the category and a badge per sport on the card', () => {
    render(<ArticleCard article={article({ category: 'competition', sports: ['trail', 'running'] })} />, { wrapper });
    const tags = screen.getByTestId('article-tags');
    expect(tags).toHaveTextContent('Competición');
    expect(tags).toHaveTextContent('Trail');
    expect(tags).toHaveTextContent('Running');
  });

  it('adds the category and sports to the RSS items and the JSON-LD', () => {
    const xml = buildRss({
      locale: 'es',
      title: 'T',
      description: 'D',
      items: [article({ category: 'event', sports: ['cycling'] })],
      categoryNames: { event: 'Eventos', cycling: 'Ciclismo' },
    });
    expect(xml).toContain('<category>Eventos</category>');
    expect(xml).toContain('<category>Ciclismo</category>');
    const ld = articleLd({
      type: 'news',
      headline: 'H',
      description: 'D',
      path: '/es/noticias/x',
      locale: 'es',
      publishedAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z',
      about: ['Ciclismo'],
    });
    expect(ld).toMatchObject({ about: [{ '@type': 'Thing', name: 'Ciclismo' }] });
  });
});
