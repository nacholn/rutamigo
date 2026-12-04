import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CursorPage,
  FeedItem,
  FeedMeetup,
  GroupSummary,
  MeetupSummary,
  Profile,
  PublicMeetupSummary,
} from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import { exploreGroupMeetupsHref, exploreNearParams, exploreSeeAllHref, seatsState, sharesSport, sportListPath } from '@/lib/home';
import { getLandingData } from '@/lib/landing-data';
import { jsonLdHtml, organizationLd, websiteLd } from '@/lib/structured-data';
import { AccountCta, accountCtaTarget } from '@/components/home/AccountCta';
import { PopularGroups } from '@/components/home/PopularGroups';
import { SportCards } from '@/components/home/SportCards';
import { UpcomingMeetups } from '@/components/home/UpcomingMeetups';
import PrivateHomePage from '@/app/[locale]/private/page';
import { ShellBadgesProvider } from '@/contexts/ShellBadgesContext';
import { feedTabHref, readFeedTab } from '@/lib/feed';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private',
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

// Mobile layout by default: no desktop rail (its sections have their own tests).
const media = vi.hoisted(() => ({ desktop: false }));
vi.mock('@/hooks/useMediaQuery', () => ({ DESKTOP_QUERY: '(min-width: 64rem)', useMediaQuery: () => media.desktop }));

const auth = vi.hoisted(() => ({ status: 'ready' as string, profile: null as unknown }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, status: 200 });
const page = <T,>(items: T[]): ApiResult<CursorPage<T>> => ok({ items, nextCursor: null });
const fail: ApiResult<never> = { ok: false, error: 'network', status: 0 };

const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {ui}
  </NextIntlClientProvider>
);

const MADRID = { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 };

function meetup(extra: Partial<MeetupSummary> = {}): MeetupSummary {
  return {
    id: 'm1',
    slug: 'rodaje-del-sabado',
    sport: 'running',
    discipline: null,
    title: 'Rodaje del sábado',
    startsAt: '2026-12-05T08:30:00.000Z',
    timezone: 'Europe/Madrid',
    municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' } as MeetupSummary['municipality'],
    group: null,
    level: null,
    paceMinSecPerKm: null,
    paceMaxSecPerKm: null,
    distanceKm: null,
    elevationGainM: null,
    estimatedMinutes: null,
    visibility: 'public',
    status: 'scheduled',
    counts: { signedUp: 3, guests: 0, waitlisted: 0, capacity: 10, seatsLeft: 7 },
    mainImagePathBase: null,
    distanceFromKm: null,
    myStatus: null,
    isOrganizer: false,
    ...extra,
  };
}

function publicMeetup(extra: Partial<PublicMeetupSummary> = {}): PublicMeetupSummary {
  const { myStatus: _s, isOrganizer: _o, ...rest } = meetup();
  return { ...rest, organizerName: 'Olga', ...extra };
}

function group(extra: Partial<GroupSummary> = {}): GroupSummary {
  return {
    id: 'g1',
    slug: 'trail-madrid',
    name: 'Trail Madrid',
    type: 'local',
    visibility: 'public',
    joinPolicy: 'open',
    municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' } as GroupSummary['municipality'],
    sports: [{ sport: 'running', levels: [], disciplines: [] }] as unknown as GroupSummary['sports'],
    memberCount: 42,
    mainImagePathBase: null,
    membership: null,
    distanceKm: null,
    ...extra,
  };
}

function profile(extra: Partial<Profile> = {}): Profile {
  return {
    id: 'p1',
    userId: 'u1',
    email: 'ana@example.com',
    name: 'Ana García',
    bio: null,
    avatarPathBase: null,
    locale: 'es',
    municipality: MADRID as Profile['municipality'],
    isAdmin: false,
    isActive: true,
    sports: [{ sport: 'running', level: 'intermediate', disciplines: [], paceSecPerKm: null, attributes: {}, isPrimary: true }],
    lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

// ── Landing ────────────────────────────────────────────────────────────────────

describe('landing data (server, ISR)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('INTERNAL_API_URL', 'http://rutamigo-backend:3001');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify({ success: status < 400, data }), { status, headers: { 'Content-Type': 'application/json' } });

  it('reads the next meetups and groups from the internal API with a 5-minute revalidate', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/meetups') ? json({ items: [publicMeetup()], nextCursor: null }) : json({ items: [group()], nextCursor: null })
    );
    const data = await getLandingData();
    expect(data.meetups?.map((m) => m.title)).toEqual(['Rodaje del sábado']);
    expect(data.groups?.map((g) => g.name)).toEqual(['Trail Madrid']);
    const urls = fetchMock.mock.calls.map(([url]) => url).sort();
    expect(urls).toEqual([
      'http://rutamigo-backend:3001/api/public/groups?sort=members&limit=6',
      'http://rutamigo-backend:3001/api/public/meetups?limit=6',
    ]);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ next: { revalidate: 300 } });
  });

  it('is null per section when the API is down or answers an error', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/meetups')) throw new TypeError('fetch failed');
      return json(null, 500);
    });
    expect(await getLandingData()).toEqual({ meetups: null, groups: null });
  });
});

describe('landing sections', () => {
  it('render the server data: sport, time in the meetup zone, town, seats and links', () => {
    const canary = publicMeetup({
      id: 'm2',
      slug: 'roque-nublo',
      sport: 'trekking',
      title: 'Roque Nublo',
      timezone: 'Atlantic/Canary',
      counts: { signedUp: 10, guests: 0, waitlisted: 2, capacity: 10, seatsLeft: 0 },
    });
    render(withIntl(<UpcomingMeetups meetups={[publicMeetup(), canary]} locale="es" />));
    const section = screen.getByRole('region', { name: 'Próximas citas' });
    const cards = within(section).getAllByRole('article');
    expect(cards).toHaveLength(2);
    // 08:30 UTC = 09:30 in Madrid, 08:30 in the Canaries (each in its own zone).
    expect(cards[0]).toHaveTextContent('09:30');
    expect(cards[0]).toHaveTextContent('Quedan 7 plazas');
    expect(cards[0]).toHaveTextContent('Madrid');
    expect(within(cards[0]!).getByText('Running')).toBeInTheDocument();
    expect(cards[1]).toHaveTextContent('08:30');
    expect(cards[1]).toHaveTextContent('Completa · lista de espera');
    expect(within(cards[1]!).getByRole('link', { name: 'Roque Nublo' })).toHaveAttribute('href', '/es/meetups/roque-nublo');
    expect(within(section).getByRole('link', { name: 'Ver todas las citas' })).toHaveAttribute('href', '/es/meetups');
  });

  it('shows popular groups linking to the public group page', () => {
    render(withIntl(<PopularGroups groups={[group()]} locale="es" />));
    const section = screen.getByRole('region', { name: 'Grupos populares' });
    expect(within(section).getByRole('link', { name: /Trail Madrid/ })).toHaveAttribute('href', '/es/groups/trail-madrid');
    expect(section).toHaveTextContent('42 miembros');
  });

  it('hide themselves when the fetch failed or there is nothing', () => {
    const { container } = render(
      withIntl(
        <>
          <UpcomingMeetups meetups={null} locale="es" />
          <UpcomingMeetups meetups={[]} locale="es" />
          <PopularGroups groups={null} locale="es" />
        </>
      )
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('links every sport to its public meetups and groups', () => {
    render(withIntl(<SportCards locale="es" />));
    expect(screen.getByRole('link', { name: 'Citas de Trail' })).toHaveAttribute('href', '/es/meetups?sport=trail');
    expect(screen.getByRole('link', { name: 'Grupos de Trail' })).toHaveAttribute('href', '/es/groups?sport=trail');
    expect(screen.getByRole('link', { name: 'Citas de Running' })).toHaveAttribute('href', '/es/meetups?sport=running');
    expect(sportListPath('en', 'groups', 'trekking')).toBe('/en/groups?sport=trekking');
  });

  it('seats line: free seats, full, no cap', () => {
    expect(seatsState({ seatsLeft: 3 })).toEqual({ key: 'seatsLeft', count: 3 });
    expect(seatsState({ seatsLeft: 0 })).toEqual({ key: 'full', count: 0 });
    expect(seatsState({ seatsLeft: null })).toEqual({ key: 'noLimit', count: 0 });
  });

  it('JSON-LD: Organization + WebSite, never closing the script tag', () => {
    const html = jsonLdHtml([organizationLd('Hola </script>'), websiteLd('es', 'x')]);
    expect(html).not.toContain('</script>');
    const parsed = JSON.parse(html) as Array<Record<string, unknown>>;
    expect(parsed.map((d) => d['@type'])).toEqual(['Organization', 'WebSite']);
    expect(parsed[1]).toMatchObject({ inLanguage: 'es', url: expect.stringMatching(/\/es$/) });
  });
});

describe('landing CTA without a redirect flicker', () => {
  const labels = { register: 'Quiero unirme', onboarding: 'Terminar mi perfil', meetups: 'Ir a mis citas' };
  afterEach(() => {
    auth.status = 'ready';
  });

  it('maps the account status to a destination', () => {
    expect(accountCtaTarget('loading')).toBe('register');
    expect(accountCtaTarget('signedOut')).toBe('register');
    expect(accountCtaTarget('blocked')).toBe('register');
    expect(accountCtaTarget('needsOnboarding')).toBe('onboarding');
    expect(accountCtaTarget('ready')).toBe('meetups');
    expect(accountCtaTarget('error')).toBe('meetups');
  });

  it('guests (and loading) get the register CTA; signed-in users "Go to my meetups"', () => {
    auth.status = 'loading';
    const { rerender } = render(withIntl(<AccountCta locale="es" labels={labels} className="" />));
    expect(screen.getByRole('link', { name: 'Quiero unirme' })).toHaveAttribute('href', '/es/register');
    auth.status = 'ready';
    rerender(withIntl(<AccountCta locale="es" labels={labels} className="" />));
    expect(screen.getByRole('link', { name: 'Ir a mis citas' })).toHaveAttribute('href', '/es/private/meetups?tab=going');
  });
});

// ── Private Explore ────────────────────────────────────────────────────────────

describe('explore helpers', () => {
  it('builds the near-me query from the profile town and sports', () => {
    expect(exploreNearParams(profile())).toEqual({ near: '28079', radiusKm: '25', sport: 'running' });
    const two = profile({
      sports: [...profile().sports, { sport: 'trail', level: 'beginner', disciplines: [], paceSecPerKm: null, attributes: {}, isPrimary: false }],
    });
    expect(exploreNearParams(two)).toEqual({ near: '28079', radiusKm: '25' });
    expect(exploreNearParams(profile(), 'meetups')).toEqual({ near: '28079', radiusKm: '25', sport: 'running', excludeGoing: 'true' });
    expect(exploreGroupMeetupsHref('es')).toBe('/es/private/meetups?groups=mine');
    expect(exploreNearParams(profile({ municipality: null }))).toBeNull();
    expect(exploreSeeAllHref('es', 'groups', profile())).toBe(
      '/es/private/groups?tab=discover&municipality=28079&area=near&radius=25&sport=running'
    );
    expect(sharesSport(['trail'], ['running'])).toBe(false);
    expect(sharesSport(['trail', 'running'], ['running'])).toBe(true);
    expect(sharesSport([], ['running'])).toBe(true);
  });
});

describe('private home: social feed', () => {
  const feedMeetup = (extra: Partial<FeedMeetup> = {}): FeedMeetup => ({
    ...meetup({ id: 'fm1', title: 'Tirada larga del club', group: { id: 'g1', slug: 'trail-madrid', name: 'Trail Madrid' }, distanceKm: 18, elevationGainM: 650 }),
    route: { id: 'r1', slug: 'pedriza', title: 'La Pedriza', distanceKm: 18, elevationGainM: 650, url: 'https://es.wikiloc.com/rutas/123' },
    stravaUrl: 'https://www.strava.com/clubs/1',
    goingCount: 12,
    capacity: 20,
    viewerStatus: 'none',
    friendsGoing: [
      { userId: 'f1', name: 'Luis', avatarPathBase: null },
      { userId: 'f2', name: 'Marta', avatarPathBase: null },
      { userId: 'f3', name: 'Pablo', avatarPathBase: null },
    ],
    friendsGoingCount: 5,
    ...extra,
  });

  const items: FeedItem[] = [
    { type: 'meetup', id: 'meetup:fm1', ts: new Date().toISOString(), meetup: feedMeetup() },
    {
      type: 'photos',
      id: 'photos:fm2',
      ts: new Date().toISOString(),
      meetup: feedMeetup({ id: 'fm2', title: 'Subida al Abantos', status: 'finished' }),
      photos: [1, 2, 3, 4].map((n) => ({ id: `p${n}`, pathBase: `meetups/fm2/p${n}`, authorId: 'f1', authorName: 'Luis' })),
      photoCount: 7,
    },
    {
      type: 'group_join',
      id: 'group_join:g2:f2',
      ts: new Date().toISOString(),
      friend: { userId: 'f2', name: 'Marta', avatarPathBase: null },
      group: { id: 'g2', slug: 'corredores-retiro', name: 'Corredores del Retiro', visibility: 'public', mainImagePathBase: null, memberCount: 31 },
    },
    {
      type: 'attended',
      id: 'attended:fm3:f3',
      ts: new Date().toISOString(),
      friend: { userId: 'f3', name: 'Pablo', avatarPathBase: null },
      meetup: feedMeetup({ id: 'fm3', title: 'Series en pista', status: 'finished', estimatedMinutes: 75, friendsGoing: [], friendsGoingCount: 0 }),
    },
  ];

  const feedCalls = () => api.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith('/api/private/feed'));

  function renderHome(badges = 0) {
    return render(
      withIntl(
        <ShellBadgesProvider initial={{ notifications: badges }}>
          <PrivateHomePage />
        </ShellBadgesProvider>
      )
    );
  }

  beforeEach(() => {
    api.mockReset();
    nav.search = '';
    media.desktop = false;
    auth.profile = profile();
  });

  it('adds the discovery rail only on desktop', async () => {
    api.mockResolvedValue(page([]) as never);
    const { unmount } = renderHome();
    expect(screen.queryByTestId('home-rail')).not.toBeInTheDocument();
    await screen.findByTestId('feed-empty-following');
    unmount();
    media.desktop = true;
    renderHome();
    const rail = screen.getByTestId('home-rail');
    expect(within(rail).getByRole('heading', { name: 'Grupos para ti' })).toBeInTheDocument();
    await screen.findByTestId('feed-empty-following');
  });

  it('reads the tab from the URL and builds tab links', () => {
    expect(readFeedTab('nearby')).toBe('nearby');
    expect(readFeedTab('nope')).toBe('following');
    expect(feedTabHref('es', 'following')).toBe('/es/private');
    expect(feedTabHref('es', 'mine')).toBe('/es/private?tab=mine');
  });

  it('greets, shows the tabs and asks the feed for "following"', async () => {
    api.mockResolvedValue(page(items) as never);
    renderHome();
    expect(screen.getByRole('heading', { level: 1, name: 'Hola, Ana' })).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Secciones del inicio' }));
    expect(tabs.getByRole('link', { name: 'Siguiendo' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Cerca de ti' })).toHaveAttribute('href', '/es/private?tab=nearby');
    expect(tabs.getByRole('link', { name: 'Mis citas' })).toHaveAttribute('href', '/es/private?tab=mine');
    await screen.findByTestId('feed-meetup');
    expect(feedCalls()).toEqual(['/api/private/feed?tab=following&limit=20']);
  });

  it('renders every item type', async () => {
    api.mockResolvedValue(page(items) as never);
    renderHome();
    const card = await screen.findByTestId('feed-meetup');
    expect(within(card).getByRole('heading', { level: 3, name: 'Tirada larga del club' })).toBeInTheDocument();
    expect(within(card).getByText('Luis, Marta y 3 amigos más van')).toBeInTheDocument();
    expect(within(card).getByText('12/20')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Me apunto' })).toHaveAttribute('href', '/es/private/meetups/fm1');
    expect(within(card).getByRole('link', { name: /^Wikiloc/ })).toHaveAttribute('href', 'https://es.wikiloc.com/rutas/123');
    expect(within(card).getByRole('link', { name: /^Strava/ })).toHaveAttribute('target', '_blank');

    const photos = screen.getByTestId('feed-photos');
    expect(within(photos).getByRole('heading', { name: 'Fotos de Subida al Abantos' })).toBeInTheDocument();
    expect(within(photos).getAllByRole('img')).toHaveLength(4);
    expect(within(photos).getByText('+3')).toBeInTheDocument();

    const join = screen.getByTestId('feed-group-join');
    expect(join).toHaveTextContent('Marta se ha unido a Corredores del Retiro');
    expect(within(join).getByRole('link', { name: /Ver grupo/ })).toHaveAttribute('href', '/es/private/groups/corredores-retiro');

    const attended = screen.getByTestId('activity-card');
    expect(attended).toHaveTextContent('Pablo fue a');
    expect(within(attended).getByRole('heading', { name: 'Series en pista' })).toBeInTheDocument();
    expect(within(attended).getByText('1 h 15 min')).toBeInTheDocument();
  });

  it('puts the people card after the third item on "following"', async () => {
    api.mockResolvedValue(page(items) as never);
    renderHome();
    await screen.findByTestId('feed-meetup');
    const rows = within(screen.getByTestId('home-feed-list')).getAllByRole('listitem').filter((li) => li.parentElement === screen.getByTestId('home-feed-list'));
    expect(rows[3]).toHaveAttribute('data-testid', 'feed-people-card');
  });

  it('switching tab asks the API for that tab', async () => {
    nav.search = 'tab=mine';
    api.mockResolvedValue(page([]) as never);
    renderHome();
    expect(await screen.findByTestId('feed-empty-mine')).toBeInTheDocument();
    expect(feedCalls()).toEqual(['/api/private/feed?tab=mine&limit=20']);
    expect(screen.getByRole('link', { name: 'Crear una cita' })).toHaveAttribute('href', '/es/private/meetups/new');
    expect(screen.getByRole('link', { name: 'Explorar citas' })).toHaveAttribute('href', '/es/private/explore');
  });

  it('pages with the cursor ("Load more")', async () => {
    api.mockImplementation(async (path: string) =>
      (path.includes('cursor=c1') ? ok({ items: [items[2]], nextCursor: null }) : ok({ items: [items[0]], nextCursor: 'c1' })) as never
    );
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByTestId('feed-group-join')).toBeInTheDocument();
    expect(feedCalls()).toEqual(['/api/private/feed?tab=following&limit=20', '/api/private/feed?tab=following&limit=20&cursor=c1']);
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('empty "following" sends you to find people', async () => {
    api.mockResolvedValue(page([]) as never);
    renderHome();
    expect(await screen.findByTestId('feed-empty-following')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Busca gente y grupos' })).toHaveAttribute('href', '/es/private/explore?tab=people');
  });

  it('"nearby" without a town asks for it and does not fetch', async () => {
    nav.search = 'tab=nearby';
    auth.profile = profile({ municipality: null });
    api.mockResolvedValue(page([]) as never);
    renderHome();
    expect(screen.getByTestId('feed-empty-nearbyNoTown')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Añadir mi municipio' })).toHaveAttribute('href', '/es/private/settings/profile');
    await Promise.resolve();
    expect(feedCalls()).toEqual([]);
  });

  it('an error shows Retry, which refetches', async () => {
    let calls = 0;
    api.mockImplementation(async () => {
      calls += 1;
      return (calls === 1 ? fail : page([items[0]])) as never;
    });
    renderHome();
    const alert = await screen.findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('feed-meetup')).toBeInTheDocument();
  });

  it('shows a slim banner when there are unread notifications', async () => {
    api.mockResolvedValue(page([]) as never);
    renderHome(2);
    expect(screen.getByTestId('home-unread-banner')).toHaveAttribute('href', '/es/private/notifications?filter=unread');
    expect(screen.getByTestId('home-unread-banner')).toHaveTextContent('Tienes 2 notificaciones sin leer');
    await screen.findByTestId('feed-empty-following');
  });
});
