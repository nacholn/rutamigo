import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CityGroupCount, GroupSummary } from '@rutamigo/config';
import es from '@/messages/es.json';
import { CONTENT_PATHNAMES, articleLandingRoute } from '@/lib/content-pathnames';
import { filtersAlternates, filtersCanonical, filtersHref } from '@/lib/articles-api';
import { citiesByProvince, cityPath, nearbyCities } from '@/lib/cities';
import { publicGroupPath } from '@/lib/groups';
import { publicMeetupPath } from '@/lib/meetups';
import { GroupCard } from '@/components/groups/GroupCard';
import { HeroMeetupCarousel, type HeroSampleCard } from '@/components/home/HeroMeetupCarousel';

const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {ui}
  </NextIntlClientProvider>
);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('translated public paths', () => {
  it('maps groups, meetups and the city directory to Spanish paths', () => {
    expect(CONTENT_PATHNAMES['/groups']).toEqual({ es: '/grupos', en: '/groups' });
    expect(CONTENT_PATHNAMES['/groups/[slug]']).toEqual({ es: '/grupos/[slug]', en: '/groups/[slug]' });
    expect(CONTENT_PATHNAMES['/groups/cities']).toEqual({ es: '/grupos/ciudades', en: '/groups/cities' });
    expect(CONTENT_PATHNAMES['/groups/cities/[city]']).toEqual({ es: '/grupos/ciudades/[city]', en: '/groups/cities/[city]' });
    expect(CONTENT_PATHNAMES['/meetups']).toEqual({ es: '/citas', en: '/meetups' });
    expect(CONTENT_PATHNAMES['/meetups/[idOrSlug]']).toEqual({ es: '/citas/[idOrSlug]', en: '/meetups/[idOrSlug]' });
    expect(publicGroupPath('es', 'trail-vigo')).toBe('/es/grupos/trail-vigo');
    expect(publicMeetupPath('en', 'rodaje')).toBe('/en/meetups/rodaje');
    expect(cityPath('es', 'vigo')).toBe('/es/grupos/ciudades/vigo');
  });

  it('maps every news landing to its translated segment', () => {
    expect(CONTENT_PATHNAMES[articleLandingRoute({ kind: 'category', value: 'competition' })]).toEqual({
      es: '/noticias/competiciones',
      en: '/news/races',
    });
    expect(CONTENT_PATHNAMES['/news/sport/trekking']).toEqual({ es: '/noticias/trekking', en: '/news/hiking' });
    expect(CONTENT_PATHNAMES['/news/sport/cycling']).toEqual({ es: '/noticias/ciclismo', en: '/news/cycling' });
  });
});

describe('news filter URLs', () => {
  it('sends each filter to its landing and a combination to the category one', () => {
    expect(filtersHref('es', 'news', { category: null, sport: null })).toBe('/es/noticias');
    expect(filtersHref('es', 'news', { category: 'competition', sport: null })).toBe('/es/noticias/competiciones');
    expect(filtersHref('es', 'news', { category: null, sport: 'running' }, 2)).toBe('/es/noticias/running?page=2');
    expect(filtersHref('en', 'news', { category: 'event', sport: 'trail' })).toBe('/en/news/events?sport=trail');
  });

  it('canonicalises a combination to the category landing alone', () => {
    expect(filtersCanonical('es', 'news', { category: 'club', sport: 'cycling' }, 3)).toBe('/es/noticias/clubes');
    expect(filtersCanonical('es', 'news', { category: null, sport: 'trekking' }, 2)).toBe('/es/noticias/trekking?page=2');
    expect(filtersAlternates('news', { category: null, sport: 'trekking' })).toEqual({
      es: '/es/noticias/trekking',
      en: '/en/news/hiking',
    });
  });
});

const city = (extra: Partial<CityGroupCount>): CityGroupCount => ({
  id: '28079',
  slug: 'madrid',
  name: 'Madrid',
  provinceCode: '28',
  provinceName: 'Madrid',
  latitude: 40.4168,
  longitude: -3.7038,
  groupCount: 5,
  ...extra,
});

describe('city directory', () => {
  it('groups towns by province, A–Z', () => {
    const grouped = citiesByProvince([
      city({ id: '36057', slug: 'vigo', name: 'Vigo', provinceName: 'Pontevedra' }),
      city({ id: '28134', slug: 'san-sebastian-de-los-reyes', name: 'San Sebastián de los Reyes' }),
      city({}),
    ]);
    expect(grouped.map((g) => g.province)).toEqual(['Madrid', 'Pontevedra']);
    expect(grouped[0]?.cities.map((c) => c.name)).toEqual(['Madrid', 'San Sebastián de los Reyes']);
  });

  it('lists nearby towns with groups, nearest first, without the town itself', () => {
    const all = [
      city({}),
      city({ id: '28134', slug: 'sanse', name: 'San Sebastián de los Reyes', latitude: 40.5474, longitude: -3.6261 }),
      city({ id: '28006', slug: 'alcobendas', name: 'Alcobendas', latitude: 40.5373, longitude: -3.6372 }),
      city({ id: '36057', slug: 'vigo', name: 'Vigo', latitude: 42.2406, longitude: -8.7207 }),
    ];
    const near = nearbyCities({ id: '28134', latitude: 40.5474, longitude: -3.6261 }, all);
    expect(near.map((c) => c.slug)).toEqual(['alcobendas', 'madrid']);
  });
});

const group = (extra: Partial<GroupSummary> = {}): GroupSummary =>
  ({
    id: 'g1',
    slug: 'trail-madrid',
    name: 'Trail Madrid',
    type: 'local',
    memberCount: 42,
    sports: [],
    municipality: null,
    membership: null,
    distanceKm: null,
    joinPolicy: 'open',
    mainImagePathBase: null,
    ...extra,
  }) as GroupSummary;

describe('GroupCard', () => {
  it('shows the main photo when the group has one', () => {
    const { container } = render(withIntl(<GroupCard group={group({ mainImagePathBase: 'groups/g1/img1' })} href="/es/grupos/trail-madrid" />));
    const img = container.querySelector('img');
    expect(img?.getAttribute('src') ?? img?.getAttribute('srcset') ?? '').toContain('groups/g1/img1');
    expect(screen.queryByText('TM')).not.toBeInTheDocument();
  });

  it('falls back to the initials without a photo', () => {
    const { container } = render(withIntl(<GroupCard group={group()} href="/es/grupos/trail-madrid" />));
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('TM')).toBeInTheDocument();
  });
});

const sample = (sport: HeroSampleCard['sport'], title: string): HeroSampleCard => ({
  sport,
  label: sport,
  title,
  when: 'Sábado',
  where: 'Madrid',
  distance: '10 km',
  elevation: '+100 m',
  pace: '6:00 /km',
  going: '10 apuntados',
  seats: 'Quedan 5 plazas',
  badge: '10 km',
});

const labels = { label: 'Citas de ejemplo', distance: 'Distancia', elevation: 'Desnivel', pace: 'Ritmo', show: ['Ver running', 'Ver trail'] };
const cards = [sample('running', 'Rodaje'), sample('trail', 'Subida')];

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }));
}

describe('HeroMeetupCarousel', () => {
  it('rotates the sample cards on its own', () => {
    mockReducedMotion(false);
    vi.useFakeTimers();
    render(<HeroMeetupCarousel cards={cards} labels={labels} intervalMs={1000} />);
    expect(screen.getByTestId('hero-card-running')).toHaveAttribute('aria-hidden', 'false');
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId('hero-card-trail')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByTestId('hero-card-running')).toHaveAttribute('aria-hidden', 'true');
  });

  it('stays still with reduced motion, and the dots pick a card', () => {
    mockReducedMotion(true);
    vi.useFakeTimers();
    render(<HeroMeetupCarousel cards={cards} labels={labels} intervalMs={1000} />);
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByTestId('hero-card-running')).toHaveAttribute('aria-hidden', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Ver trail' }));
    expect(screen.getByRole('button', { name: 'Ver trail' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByTestId('hero-card-trail')).getByText('Subida')).toBeInTheDocument();
    expect(screen.getByTestId('hero-card-trail')).toHaveAttribute('aria-hidden', 'false');
  });
});
