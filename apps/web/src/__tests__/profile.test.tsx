import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeetupSummary, Relationship, UserOverview, UserStats, UserStatsWeek } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import { ProfileView, profileShareUrl, shareProfile } from '@/components/profile/ProfileView';
import { WeeklyChart } from '@/components/profile/WeeklyChart';
import { userStatsPath } from '@/hooks/useUserStats';
import {
  formatKm,
  isEmptyWeeks,
  monthTicks,
  niceMax,
  profileTabHref,
  readProfileTab,
  splitMinutes,
  weekRangeLabel,
} from '@/lib/profile-stats';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '', pathname: '/es/private/profile' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

const USER_ID = '0b9f5c8e-7a52-4c1e-9d3a-2f6b1a4c8e11';

/** 12 Mondays from 2026-09-14 to 2026-11-30 with the given distances. */
function weeksOf(distances: number[]): UserStatsWeek[] {
  return distances.map((distanceKm, i) => {
    const date = new Date(Date.UTC(2026, 8, 14 + i * 7));
    return {
      weekStart: date.toISOString().slice(0, 10),
      meetups: distanceKm > 0 ? 1 : 0,
      distanceKm,
      elevationM: distanceKm * 50,
      durationMin: distanceKm * 6,
    };
  });
}

const DISTANCES = [0, 5, 12.5, 0, 8, 20, 0, 0, 10, 15, 6, 25.5];

function stats(extra: Partial<UserStats> = {}, distances = DISTANCES): UserStats {
  const weeks = weeksOf(distances);
  return {
    restricted: false,
    sport: null,
    weeks,
    totals: { meetups: 8, distanceKm: 102, elevationM: 5100, durationMin: 612 },
    thisWeek: weeks[weeks.length - 1]!,
    lifetime: { meetups: 40, groups: 3, friends: 12, routesCreated: 2 },
    sportsPracticed: [
      { sport: 'trail', meetups: 30 },
      { sport: 'running', meetups: 10 },
    ],
    ...extra,
  };
}

function meetup(extra: Partial<MeetupSummary> = {}): MeetupSummary {
  return {
    id: 'm1',
    slug: 'galineiro',
    sport: 'trail',
    discipline: null,
    title: 'Subida al Galiñeiro',
    startsAt: '2026-11-21T08:30:00.000Z',
    timezone: 'Europe/Madrid',
    municipality: { id: '36021', name: 'Gondomar', provinceName: 'Pontevedra' },
    group: null,
    level: null,
    paceMinSecPerKm: null,
    paceMaxSecPerKm: null,
    distanceKm: 14,
    elevationGainM: 820,
    estimatedMinutes: 150,
    visibility: 'public',
    status: 'finished',
    counts: { signedUp: 6, guests: 0, waitlisted: 0, capacity: 10, seatsLeft: 4 },
    mainImagePathBase: null,
    distanceFromKm: null,
    myStatus: null,
    isOrganizer: false,
    ...extra,
  };
}

function overview(relationship: Relationship, extra: Partial<UserOverview> = {}): UserOverview {
  return {
    userId: USER_ID,
    name: 'Ana García',
    avatarPathBase: null,
    primarySport: 'trail',
    municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' },
    bio: 'Me encanta el monte.',
    sports: [{ sport: 'trail', level: 'intermediate', disciplines: [], paceSecPerKm: 390, isPrimary: true }],
    counts: { friends: 12 },
    memberSince: '2026-05-01T10:00:00.000Z',
    relationship,
    requestId: null,
    restricted: false,
    activity: { upcoming: [meetup({ id: 'u1', title: 'Rodaje del domingo', status: 'scheduled' })], recent: [meetup()] },
    ...extra,
  };
}

type Handler = (path: string, init?: { method?: string }) => ApiResult<unknown> | undefined;

/** Stats, medals and lists by URL; `extra` can answer first. */
function routeApi({ statsFor = () => stats(), extra }: { statsFor?: (path: string) => UserStats; extra?: Handler } = {}) {
  api.mockImplementation(async (url, init) => {
    const path = String(url);
    const custom = extra?.(path, init);
    if (custom) return custom as never;
    if (path.includes('/stats')) return ok(statsFor(path)) as never;
    if (path.startsWith('/api/private/rankings')) return ok([]) as never;
    if (path.includes('/count')) return ok({ received: 0 }) as never;
    return ok({ items: [], nextCursor: null }) as never;
  });
}

function renderProfile(value: UserOverview, handlers: { onChange?: (o: UserOverview) => void } = {}) {
  return render(
    <ProfileView overview={value} onChange={handlers.onChange ?? vi.fn()} onReload={vi.fn()} onGone={vi.fn()} />,
    { wrapper }
  );
}

const apiPaths = () => api.mock.calls.map(([path]) => String(path));

beforeEach(() => {
  api.mockReset();
  Object.values(toasts).forEach((fn) => fn.mockReset());
  nav.search = '';
  nav.pathname = '/es/private/profile';
});

describe('profile helpers', () => {
  it('reads tabs (groups and routes only for yourself) and builds their links', () => {
    expect(readProfileTab('routes', true)).toBe('routes');
    expect(readProfileTab('routes', false)).toBe('summary');
    expect(readProfileTab('activity', false)).toBe('activity');
    expect(readProfileTab(null, true)).toBe('summary');
    expect(profileTabHref('/es/private/profile', 'summary')).toBe('/es/private/profile');
    expect(profileTabHref('/es/private/profile', 'groups')).toBe('/es/private/profile?tab=groups');
  });

  it('rounds the chart scale to nice numbers', () => {
    expect(niceMax(0)).toBe(10);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(12.5)).toBe(20);
    expect(niceMax(25.5)).toBe(50);
    expect(niceMax(22)).toBe(25);
    expect(niceMax(180)).toBe(200);
  });

  it('formats weeks, months, km and minutes', () => {
    expect(weekRangeLabel('2026-11-30', 'es')).toBe('30 nov – 6 dic');
    expect(monthTicks(weeksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 'es').map((t) => t.label)).toEqual(['sept', 'oct', 'nov']);
    expect(monthTicks(weeksOf([1, 1, 1]), 'en').map((t) => t.index)).toEqual([0]);
    expect(formatKm(25.5, 'es')).toBe('25,5');
    expect(formatKm(3, 'en')).toBe('3.0');
    expect(splitMinutes(270)).toEqual({ h: 4, m: 30 });
    expect(isEmptyWeeks(weeksOf([0, 0]))).toBe(true);
    expect(userStatsPath('me', 'trail')).toBe('/api/private/users/me/stats?sport=trail&weeks=12');
    expect(userStatsPath(USER_ID, null)).toBe(`/api/private/users/${USER_ID}/stats?weeks=12`);
  });
});

describe('WeeklyChart', () => {
  it('draws one point per week, gridlines and an accessible summary and table', () => {
    render(<WeeklyChart weeks={weeksOf(DISTANCES)} selected={11} onSelect={vi.fn()} />, { wrapper });
    expect(screen.getAllByTestId('chart-point')).toHaveLength(12);
    expect(screen.getAllByTestId('chart-gridline-label').map((n) => n.textContent)).toEqual(['0', '25', '50 km']);
    expect(screen.getByRole('img')).toHaveAttribute(
      'aria-label',
      'Distancia por semana de las últimas 12 semanas: 102,0 km en total, 25,5 km la semana con más.'
    );
    const table = screen.getByTestId('chart-table');
    expect(table).toHaveClass('sr-only');
    expect(within(table).getAllByRole('row')).toHaveLength(13);
    expect(within(table).getByRole('rowheader', { name: '30 nov – 6 dic' })).toBeInTheDocument();
    expect(screen.getAllByTestId('chart-point')[11]).toHaveAttribute('data-selected', 'true');
    expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument();
  });

  it('selects a week on tap and with the arrow keys', () => {
    const onSelect = vi.fn();
    render(<WeeklyChart weeks={weeksOf(DISTANCES)} selected={5} onSelect={onSelect} />, { wrapper });
    fireEvent.click(screen.getByTestId('chart-week-2'));
    expect(onSelect).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(screen.getByTestId('weekly-chart'), { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith(4);
    fireEvent.keyDown(screen.getByTestId('weekly-chart'), { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith(11);
  });

  it('all zeros: flat line and the hint', () => {
    render(<WeeklyChart weeks={weeksOf(Array(12).fill(0))} selected={11} onSelect={vi.fn()} />, { wrapper });
    expect(screen.getByTestId('chart-empty')).toHaveTextContent('Apúntate a una cita para empezar a sumar');
    expect(screen.getAllByTestId('chart-gridline-label').map((n) => n.textContent)).toEqual(['0', '5', '10 km']);
  });
});

describe('ProfileView (you)', () => {
  it('header: name, town, sports, counters and Edit profile + Share profile', async () => {
    routeApi();
    renderProfile(overview('self'));
    expect(screen.getByRole('heading', { level: 1, name: 'Ana García' })).toBeInTheDocument();
    expect(screen.getByText('Madrid · Madrid')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Deportes' })).getByText('Trail')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar perfil' })).toHaveAttribute('href', '/es/private/settings/profile');
    expect(screen.getByRole('button', { name: 'Compartir perfil' })).toBeInTheDocument();
    const counters = await screen.findByText('3 grupos');
    expect(counters.closest('[data-testid="profile-counters"]')).toHaveTextContent('12 amigos·3 grupos·40 citas');
    expect(screen.getByRole('link', { name: '12 amigos' })).toHaveAttribute('href', '/es/private/contacts');
    expect(apiPaths()).toContain('/api/private/users/me/stats?weeks=12');
  });

  it('shares with the Web Share API, or copies the link with a toast', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    routeApi();
    renderProfile(overview('self'));
    fireEvent.click(screen.getByRole('button', { name: 'Compartir perfil' }));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({ title: 'Ana García en Rutamigo', url: `${window.location.origin}/es/private/users/${USER_ID}` })
    );
    Reflect.deleteProperty(navigator, 'share');

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    expect(await shareProfile('https://x/u', 'T', { copied: 'Copiado', failed: 'Fallo' })).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://x/u');
    expect(toasts.success).toHaveBeenCalledWith('Copiado');
    expect(profileShareUrl('https://rutamigo.com', 'en', 'u1')).toBe('https://rutamigo.com/en/private/users/u1');
  });

  it('a cancelled share sheet is not an error', async () => {
    const abort = Object.assign(new Error('cancel'), { name: 'AbortError' });
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(abort), configurable: true });
    expect(await shareProfile('https://x/u', 'T', { copied: 'Copiado', failed: 'Fallo' })).toBe('cancelled');
    expect(toasts.error).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'share');
  });

  it('has four tabs and the Summary shows progress, metrics and upcoming meetups', async () => {
    routeApi();
    renderProfile(overview('self'));
    const tabs = within(screen.getByRole('navigation', { name: 'Secciones del perfil' }));
    expect(tabs.getAllByRole('link').map((l) => l.textContent)).toEqual(['Resumen', 'Actividad', 'Grupos', 'Rutas']);
    expect(tabs.getByRole('link', { name: 'Resumen' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Rutas' })).toHaveAttribute('href', '/es/private/profile?tab=routes');

    const card = await screen.findByTestId('progress-card');
    expect(within(card).getByTestId('progress-range')).toHaveTextContent('Esta semana · 30 nov – 6 dic');
    const metrics = within(within(card).getByTestId('week-metrics'));
    expect(metrics.getByText('25,5 km')).toBeInTheDocument();
    expect(metrics.getByText('2 h 33 min')).toBeInTheDocument();
    expect(metrics.getByText('1275 m')).toBeInTheDocument();
    expect(within(card).getByText('Últimas 12 semanas')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Próximas citas' })).toBeInTheDocument();
    expect(screen.getByText('Rodaje del domingo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/es/private/meetups');
  });

  it('tapping a week updates the three metrics', async () => {
    routeApi();
    renderProfile(overview('self'));
    const card = await screen.findByTestId('progress-card');
    fireEvent.click(within(card).getByTestId('chart-week-5'));
    expect(within(card).getByTestId('progress-range')).toHaveTextContent('Semana del 19 oct – 25 oct');
    expect(within(card).getByTestId('week-metrics')).toHaveTextContent('20,0 km');
    expect(within(card).getByTestId('week-metrics')).toHaveTextContent('1000 m');
  });

  it('a sport chip refetches the stats for that sport', async () => {
    routeApi({ statsFor: (path) => (path.includes('sport=running') ? stats({ sport: 'running' }, Array(12).fill(0)) : stats()) });
    renderProfile(overview('self'));
    const card = await screen.findByTestId('progress-card');
    const chips = within(within(card).getByRole('group', { name: 'Filtrar por deporte' }));
    expect(chips.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chips.getByRole('button', { name: 'Running' }));
    expect(await within(card).findByTestId('chart-empty')).toBeInTheDocument();
    expect(apiPaths()).toContain('/api/private/users/me/stats?sport=running&weeks=12');
    expect(chips.getByRole('button', { name: 'Running' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Groups and Routes tabs load my lists', async () => {
    nav.search = 'tab=groups';
    routeApi();
    const { unmount } = renderProfile(overview('self'));
    expect(await screen.findByText('Aún no estás en ningún grupo')).toBeInTheDocument();
    expect(apiPaths()).toContain('/api/private/groups?mine=true&limit=20');
    unmount();

    nav.search = 'tab=routes';
    renderProfile(overview('self'));
    expect(await screen.findByText('Aún no has creado ninguna ruta')).toBeInTheDocument();
    expect(apiPaths()).toContain('/api/private/routes?mine=true&limit=20');
  });

  it('Activity shows my past meetups from the feed, with their photos', async () => {
    nav.search = 'tab=activity';
    const past = { ...meetup(), route: null, stravaUrl: 'https://www.strava.com/activities/9', goingCount: 6, capacity: 10, viewerStatus: 'going' as const, friendsGoing: [], friendsGoingCount: 0 };
    routeApi({
      extra: (path) =>
        path.startsWith('/api/private/feed')
          ? ok({
              items: [
                { type: 'meetup', id: 'meetup:up', ts: '2026-12-01T10:00:00.000Z', meetup: { ...past, id: 'up', title: 'Futura', status: 'scheduled' } },
                { type: 'meetup', id: 'meetup:m1', ts: '2026-11-21T12:00:00.000Z', meetup: past },
                { type: 'photos', id: 'photos:m1', ts: '2026-11-21T13:00:00.000Z', meetup: past, photos: [{ id: 'p1', pathBase: 'm/p1', authorId: null, authorName: null }], photoCount: 1 },
              ],
              nextCursor: null,
            })
          : undefined,
    });
    renderProfile(overview('self'));
    const cards = await screen.findAllByTestId('activity-card');
    expect(cards).toHaveLength(1);
    expect(within(cards[0]!).getByRole('heading', { name: 'Subida al Galiñeiro' })).toBeInTheDocument();
    expect(within(cards[0]!).getByRole('link', { name: /^Strava/ })).toBeInTheDocument();
    expect(screen.queryByText('Futura')).not.toBeInTheDocument();
    expect(apiPaths()).toContain('/api/private/feed?tab=mine&limit=20');
  });
});

describe('ProfileView (someone else)', () => {
  beforeEach(() => {
    nav.pathname = `/es/private/users/${USER_ID}`;
  });

  it('only Summary and Activity; Activity lists their recent meetups', async () => {
    nav.search = 'tab=activity';
    routeApi();
    renderProfile(overview('friends'));
    const tabs = within(screen.getByRole('navigation', { name: 'Secciones del perfil' }));
    expect(tabs.getAllByRole('link').map((l) => l.textContent)).toEqual(['Resumen', 'Actividad']);
    expect(await screen.findByTestId('activity-card')).toHaveTextContent('Subida al Galiñeiro');
    expect(apiPaths()).toContain(`/api/private/users/${USER_ID}/stats?weeks=12`);
  });

  it('private activity reads as such', () => {
    nav.search = 'tab=activity';
    routeApi();
    renderProfile(overview('none', { activity: null }));
    expect(screen.getByText('La actividad de Ana García es privada')).toBeInTheDocument();
  });

  it('restricted: header, lock card with the friend action, no tabs', async () => {
    routeApi({ statsFor: () => ({ restricted: true, sport: null, weeks: null, totals: null, thisWeek: null, lifetime: null, sportsPracticed: null }) });
    renderProfile(overview('none', { restricted: true, bio: null, counts: null, activity: null }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ana García' })).toBeInTheDocument();
    const lock = screen.getByTestId('profile-private');
    expect(lock).toHaveTextContent('Este perfil es privado');
    expect(within(lock).getByRole('button', { name: 'Añadir amigo' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Añadir amigo' })).toHaveLength(1);
    expect(screen.queryByRole('navigation', { name: 'Secciones del perfil' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('profile-counters')).not.toBeInTheDocument();
  });

  it('accept + reject for an incoming request', async () => {
    routeApi({ extra: (_path, init) => (init?.method === 'PATCH' ? ok({ id: 'r1', status: 'accepted', respondedAt: null }) : undefined) });
    const onChange = vi.fn();
    renderProfile(overview('pending_incoming', { requestId: 'r1' }), { onChange });
    expect(screen.getByText('Ana García quiere ser tu amigo.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aceptar' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ relationship: 'friends', counts: { friends: 13 } })));
  });

  it('blocking from the "⋯" menu asks first, then calls the API', async () => {
    routeApi({ extra: (_path, init) => (init?.method === 'POST' ? ok({ userId: USER_ID, blocked: true }) : undefined) });
    const onChange = vi.fn();
    renderProfile(overview('none'), { onChange });
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bloquear' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('¿Bloquear a Ana García?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bloquear' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ relationship: 'blocked_by_me', activity: null })));
    const post = api.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post?.[0]).toBe('/api/private/blocks');
  });

  it('a blocked profile only offers Unblock and loads no stats', () => {
    routeApi();
    renderProfile(overview('blocked_by_me', { bio: null, sports: [], counts: null, activity: null }));
    expect(screen.getByRole('button', { name: 'Desbloquear' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Secciones del perfil' })).not.toBeInTheDocument();
    expect(apiPaths().some((p) => p.includes('/stats'))).toBe(false);
  });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
});
