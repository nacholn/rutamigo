import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CursorPage,
  GroupSummary,
  MeetupSummary,
  NotificationItem,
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

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const auth = vi.hoisted(() => ({ status: 'ready' as string, profile: null as unknown }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

/** Realtime: `emit` fires what useLiveNotifications subscribed to. */
const realtime = vi.hoisted(() => {
  const handlers = new Map<string, Set<() => void>>();
  const value = {
    connected: true,
    on: (event: string, handler: () => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(handler);
      return () => handlers.get(event)?.delete(handler);
    },
    onReconnect: () => () => {},
    getSocket: () => null,
  };
  return { value, emit: (event: string) => handlers.get(event)?.forEach((h) => h()) };
});
vi.mock('@/contexts/RealtimeContext', () => ({ useRealtime: () => realtime.value }));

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

function notification(id: string, name: string): NotificationItem {
  return {
    id,
    type: 'friend_request',
    actor: { userId: `u-${id}`, name, avatarPathBase: null, municipality: null, primarySport: 'trail' },
    relatedType: null,
    relatedId: null,
    actionUrl: '/private/contacts?tab=requests',
    data: {},
    isRead: false,
    readAt: null,
    createdAt: new Date().toISOString(),
  } as NotificationItem;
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

describe('private Explore home', () => {
  type Routes = Partial<Record<'going' | 'myGroups' | 'near' | 'groups' | 'notifications', () => ApiResult<unknown>>>;

  /** Explore's ranking teaser: not ranked yet (its own states are tested in rankings.test.tsx). */
  const RANKING = { period: '2026-11', category: 'general', sport: 'all', isFinal: false, refreshedAt: null, items: [], me: { rank: null, score: 0, breakdown: null, toNext: null, podiumGap: null, excluded: false } };

  function route(routes: Routes) {
    api.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/private/rankings')) return ok(RANKING) as never;
      const key = path.startsWith('/api/private/meetups?going')
        ? 'going'
        : path.startsWith('/api/private/meetups?myGroups')
          ? 'myGroups'
        : path.startsWith('/api/private/meetups')
          ? 'near'
          : path.startsWith('/api/private/groups')
            ? 'groups'
            : path.startsWith('/api/private/notifications?')
              ? 'notifications'
              : null;
      const handler = key ? routes[key] : null;
      return (handler ? handler() : page([])) as never;
    });
  }

  beforeEach(() => {
    api.mockReset();
    auth.profile = profile();
  });

  it('renders the sections in order', async () => {
    route({});
    const { container } = render(withIntl(<PrivateHomePage />));
    expect(screen.getByRole('heading', { level: 1, name: 'Hola, Ana' })).toBeInTheDocument();
    const order = [...container.querySelectorAll('[data-explore-section]')].map((s) => s.getAttribute('data-explore-section'));
    // Feed first (my meetups, then for you), then the discovery rail.
    // «Novedades» (news) shows while loading and hides when there are none.
    expect(order).toEqual(['my-next-meetups', 'meetups-for-you', 'notifications', 'groups-for-you', 'routes', 'people', 'rankings', 'news']);
    const feed = screen.getByTestId('home-feed');
    expect(feed.querySelector('[data-explore-section="meetups-for-you"]')).not.toBeNull();
    expect(screen.getByTestId('home-rail').querySelector('[data-explore-section="groups-for-you"]')).not.toBeNull();
    for (const name of ['Mis próximas citas', 'Citas para ti', 'Grupos para ti', 'Notificaciones sin leer']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    await waitFor(() => expect(screen.getByText(es.private.home.nearby.empty)).toBeInTheDocument());
  });

  it('asks for meetups of my groups, then (none) meetups and groups near my town, with my only sport', async () => {
    route({});
    render(withIntl(<PrivateHomePage />));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(8));
    const paths = api.mock.calls.map(([path]) => path);
    expect(paths).toContain('/api/private/routes?near=28079&radiusKm=25&limit=3');
    expect(paths).toContain('/api/private/meetups?going=true&limit=3');
    expect(paths).toContain('/api/private/meetups?myGroups=true&excludeGoing=true&limit=12');
    expect(paths).toContain('/api/private/meetups?near=28079&radiusKm=25&sport=running&excludeGoing=true&limit=12');
    expect(paths).toContain('/api/private/groups?near=28079&radiusKm=25&sport=running&limit=12');
    expect(paths).toContain('/api/private/notifications?unreadOnly=true&limit=3');
    expect(paths).toContain('/api/private/rankings?period=current&category=general&sport=all&limit=3');
    expect(paths).toContain('/api/private/articles?locale=es&limit=3');
  });

  it('without a town: no near-me requests, a CTA to complete the profile', async () => {
    auth.profile = profile({ municipality: null });
    route({});
    render(withIntl(<PrivateHomePage />));
    // Meetups of my groups are asked first; with none, the meetups section asks for the town too.
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Añadir mi municipio' })).toHaveLength(2));
    expect(screen.getAllByRole('link', { name: 'Añadir mi municipio' })[0]).toHaveAttribute('href', '/es/private/profile');
    // Routes still load (all of them, no town filter).
    await waitFor(() => expect(api).toHaveBeenCalledTimes(6));
    expect(api.mock.calls.some(([path]) => path.includes('near='))).toBe(false);
  });

  it('shows empty states with a CTA', async () => {
    route({});
    render(withIntl(<PrivateHomePage />));
    expect(await screen.findByText(es.meetups.home.empty)).toBeInTheDocument();
    expect(await screen.findByText(es.private.home.groupsForYou.empty)).toBeInTheDocument();
    expect(await screen.findByText(es.private.home.notifications.empty)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Crear una cita' })).toHaveAttribute('href', '/es/private/meetups/new');
    expect(screen.getByRole('link', { name: 'Buscar grupos' })).toHaveAttribute('href', '/es/private/groups?tab=discover');
  });

  it('filters out what is already mine and shows the rest', async () => {
    route({
      near: () =>
        page([
          meetup({ id: 'mine', title: 'Ya voy', myStatus: 'signed_up' }),
          meetup({ id: 'other', title: 'Series en pista' }),
        ]),
      groups: () =>
        page([
          group({ id: 'in', name: 'Mi grupo', membership: { status: 'active', role: 'member' } as GroupSummary['membership'] }),
          group({ id: 'out', slug: 'nuevo', name: 'Grupo nuevo' }),
          group({ id: 'bike', slug: 'bici', name: 'Bici', sports: [{ sport: 'cycling', levels: [], disciplines: [] }] as unknown as GroupSummary['sports'] }),
        ]),
    });
    render(withIntl(<PrivateHomePage />));
    expect(await screen.findByText('Series en pista')).toBeInTheDocument();
    expect(screen.queryByText('Ya voy')).not.toBeInTheDocument();
    expect(await screen.findByText('Grupo nuevo')).toBeInTheDocument();
    expect(screen.queryByText('Mi grupo')).not.toBeInTheDocument();
    expect(screen.queryByText('Bici')).not.toBeInTheDocument();
  });

  it('an error stays inside its section and Retry refetches it', async () => {
    let calls = 0;
    route({
      near: () => {
        calls += 1;
        return calls === 1 ? fail : page([meetup({ id: 'ok', title: 'Rodaje suave' })]);
      },
    });
    render(withIntl(<PrivateHomePage />));
    const section = screen.getByRole('region', { name: 'Citas para ti' });
    const alert = await within(section).findByRole('alert');
    expect(alert).toHaveTextContent('No hemos podido cargar la lista');
    expect(await screen.findByText(es.private.home.groupsForYou.empty)).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await within(section).findByText('Rodaje suave')).toBeInTheDocument();
  });

  it('shows meetups of my groups first, with "From your groups" and See all to the My groups chip', async () => {
    route({
      myGroups: () =>
        page([
          meetup({ id: 'org', title: 'La organizo yo', isOrganizer: true }),
          meetup({ id: 'g1', title: 'Tirada larga del club', sport: 'trail' }),
        ]),
      near: () => page([meetup({ id: 'n1', title: 'Cerca pero no' })]),
    });
    render(withIntl(<PrivateHomePage />));
    const section = screen.getByRole('region', { name: 'Citas para ti' });
    // Any sport: they are my groups.
    expect(await within(section).findByText('Tirada larga del club')).toBeInTheDocument();
    expect(within(section).queryByText('La organizo yo')).not.toBeInTheDocument();
    expect(within(section).getByTestId('explore-subtitle')).toHaveTextContent('De tus grupos');
    expect(within(section).getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/es/private/meetups?groups=mine');
    expect(api.mock.calls.some(([path]) => path.startsWith('/api/private/meetups?near='))).toBe(false);
  });

  it('falls back to near me when my groups have nothing (or the API refuses myGroups)', async () => {
    route({
      myGroups: () => ({ ok: false, error: 'Validation failed', status: 400 }),
      near: () => page([meetup({ id: 'n1', title: 'Rodaje en el Retiro' })]),
    });
    render(withIntl(<PrivateHomePage />));
    const section = screen.getByRole('region', { name: 'Citas para ti' });
    expect(await within(section).findByText('Rodaje en el Retiro')).toBeInTheDocument();
    expect(within(section).getByTestId('explore-subtitle')).toHaveTextContent('Cerca de Madrid');
    expect(within(section).getByRole('link', { name: /Ver todas/ })).toHaveAttribute(
      'href',
      '/es/private/meetups?municipality=28079&area=near&radius=25&sport=running'
    );
  });

  it('the unread teaser updates on a live notification', async () => {
    let unread = [notification('n1', 'Luis')];
    route({ notifications: () => page(unread) });
    render(withIntl(<PrivateHomePage />));
    const section = screen.getByRole('region', { name: 'Notificaciones sin leer' });
    expect(await within(section).findByText(/Luis te ha enviado/)).toBeInTheDocument();
    expect(within(section).getByTestId('notification-teaser')).toHaveAttribute('href', '/es/private/contacts?tab=requests');

    unread = [notification('n2', 'Marta'), notification('n1', 'Luis')];
    act(() => realtime.emit('notification:new'));
    expect(await within(section).findByText(/Marta te ha enviado/)).toBeInTheDocument();
    expect(within(section).getAllByTestId('notification-teaser')).toHaveLength(2);
  });
});
