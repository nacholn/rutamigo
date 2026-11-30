import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GENERAL_SIGNALS,
  ORGANIZER_SIGNALS,
  SPORT_SLUGS,
  type MyRanking,
  type RankingBadge,
  type RankingList,
  type RankingPeriod,
  type RankingRow,
} from '@rutamigo/config';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { privateApi, type ApiResult } from '@/lib/api';
import {
  myRankingState,
  rankingListPath,
  rankingSearch,
  rankingsHref,
  readRankingQuery,
  signalCountsIn,
  splitPodium,
} from '@/lib/rankings';
import { RankingsView } from '@/app/[locale]/private/rankings/RankingsView';
import { MyMonthCard } from '@/app/[locale]/private/rankings/MyMonthCard';
import { RankingTeaser } from '@/app/[locale]/private/_explore/RankingTeaser';
import { RankingBadges } from '@/components/rankings/RankingBadges';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const nav = vi.hoisted(() => ({ search: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private/rankings',
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const ME_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ status: 'ready', profile: { userId: ME_ID } }) }));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, status: 200 });
const fail = (status: number, error = 'Error'): ApiResult<never> => ({ ok: false, error, status });

const MESSAGES = { es, en, fr } as const;
const NOW = new Date('2026-11-28T10:00:00.000Z');

function withIntl(ui: React.ReactNode, locale: keyof typeof MESSAGES = 'es') {
  return (
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="Europe/Madrid" now={NOW}>
      {ui}
    </NextIntlClientProvider>
  );
}

const userId = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (rank: number, score: number, name: string, id = userId(rank)): RankingRow => ({
  rank,
  score,
  user: { userId: id, name, avatarPathBase: null, municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' }, primarySport: 'trail' },
});

const me = (extra: Partial<MyRanking> = {}): MyRanking => ({
  rank: null,
  score: 0,
  breakdown: null,
  toNext: null,
  podiumGap: null,
  excluded: false,
  ...extra,
});

const rankingList = (extra: Partial<RankingList> = {}): RankingList => ({
  period: '2026-11',
  category: 'general',
  sport: 'all',
  isFinal: false,
  refreshedAt: '2026-11-28T09:55:00.000Z',
  items: [],
  me: me(),
  ...extra,
});

const PERIODS: RankingPeriod[] = [
  { period: '2026-11', isFinal: false, refreshedAt: '2026-11-28T09:55:00.000Z', finalizedAt: null },
  { period: '2026-10', isFinal: true, refreshedAt: '2026-11-03T00:07:00.000Z', finalizedAt: '2026-11-03T00:07:00.000Z' },
];

function route(list: () => ApiResult<unknown>, periods: () => ApiResult<unknown> = () => ok(PERIODS)) {
  api.mockImplementation(async (path: string) => (path.startsWith('/api/private/rankings/periods') ? periods() : list()) as never);
}

const listCalls = () => api.mock.calls.map(([path]) => path).filter((path) => !path.includes('/periods'));

beforeEach(() => {
  api.mockReset();
  nav.search = '';
  nav.replace.mockReset();
});

describe('ranking helpers', () => {
  it('reads and writes the page query, falling back to the defaults', () => {
    expect(readRankingQuery(new URLSearchParams(''))).toEqual({ category: 'general', sport: 'all', period: 'current' });
    expect(readRankingQuery(new URLSearchParams('category=organizers&sport=trail&period=2026-10'))).toEqual({
      category: 'organizers',
      sport: 'trail',
      period: '2026-10',
    });
    expect(readRankingQuery(new URLSearchParams('category=x&sport=golf&period=2026-13'))).toEqual({
      category: 'general',
      sport: 'all',
      period: 'current',
    });
    expect(rankingSearch({ category: 'general', sport: 'all', period: 'current' })).toBe('');
    expect(rankingsHref('es', { sport: 'running', period: '2026-09' })).toBe('/es/private/rankings?sport=running&period=2026-09');
    expect(rankingListPath({ category: 'organizers', sport: 'all', period: 'current' }, 50)).toBe(
      '/api/private/rankings?period=current&category=organizers&sport=all&limit=50'
    );
  });

  it('splits the podium keeping the ranks as given', () => {
    const { podium, rest } = splitPodium([row(1, 90, 'A'), row(3, 50, 'C'), row(4, 40, 'D'), row(6, 10, 'F')]);
    expect(podium.map((r) => r.rank)).toEqual([1, 3]);
    expect(rest.map((r) => r.rank)).toEqual([4, 6]);
    // Ties: never more than three podium cards.
    const tied = splitPodium([row(1, 9, 'A', userId(11)), row(1, 9, 'B', userId(12)), row(1, 9, 'C', userId(13)), row(1, 9, 'D', userId(14))]);
    expect(tied.podium).toHaveLength(3);
    expect(tied.rest).toHaveLength(1);
  });

  it('derives the "my month" state and which signals count per sport', () => {
    expect(myRankingState(me({ excluded: true, rank: 2 }))).toBe('excluded');
    expect(myRankingState(me({ rank: 4, score: 30 }))).toBe('ranked');
    expect(myRankingState(me({ breakdown: { counts: {}, points: {}, eligible: false } }))).toBe('notEligible');
    expect(myRankingState(me())).toBe('notEligible');
    expect(myRankingState(me({ breakdown: { counts: {}, points: {}, eligible: true } }))).toBe('noPoints');
    expect(signalCountsIn('friendship', 'all')).toBe(true);
    expect(signalCountsIn('friendship', 'trail')).toBe(false);
    expect(signalCountsIn('comment', 'trail')).toBe(true);
  });
});

describe('signal labels', () => {
  it.each(['es', 'en', 'fr'] as const)('labels every ranking signal in %s', (locale) => {
    const signals = MESSAGES[locale].rankings.signals as Record<string, string>;
    for (const signal of [...GENERAL_SIGNALS, ...ORGANIZER_SIGNALS]) {
      expect(signals[signal], `${locale}.${signal}`).toBeTruthy();
    }
  });

  it.each(['es', 'en', 'fr'] as const)('renders the breakdown with translated labels in %s', (locale) => {
    const counts = Object.fromEntries(GENERAL_SIGNALS.map((s, i) => [s, i + 1]));
    for (const [category, signals] of [
      ['general', GENERAL_SIGNALS],
      ['organizers', ORGANIZER_SIGNALS],
    ] as const) {
      const { unmount } = render(
        withIntl(
          <MyMonthCard
            me={me({ rank: 2, score: 40, breakdown: { counts, points: {}, eligible: true } })}
            category={category}
            sport="all"
            isFinal={false}
          />,
          locale
        )
      );
      const t = MESSAGES[locale].rankings;
      fireEvent.click(screen.getByRole('button', { name: t.me.breakdown.show }));
      const table = screen.getByRole('table', { name: t.me.breakdown.title });
      for (const signal of signals) {
        expect(within(table).getByRole('rowheader', { name: (t.signals as Record<string, string>)[signal] })).toBeInTheDocument();
      }
      unmount();
    }
  });
});

describe('My month card', () => {
  const card = (
    m: MyRanking,
    extra: {
      category?: 'general' | 'organizers';
      sport?: 'all' | 'trail';
      isFinal?: boolean;
      eligibility?: { minMeetups: number; minActiveDays: number };
    } = {}
  ) =>
    render(
      withIntl(
        <MyMonthCard
          me={m}
          category={extra.category ?? 'general'}
          sport={extra.sport ?? 'all'}
          isFinal={extra.isFinal ?? false}
          eligibility={extra.eligibility}
        />
      )
    );

  it('ranked: position, points, points to the next place and to the podium', () => {
    const { container } = card(me({ rank: 5, score: 62, toNext: 4, podiumGap: 18 }));
    expect(container.querySelector('[data-my-month]')).toHaveAttribute('data-my-month', 'ranked');
    expect(screen.getByText('N.º 5')).toBeInTheDocument();
    expect(screen.getByText('62 puntos')).toBeInTheDocument();
    expect(screen.getByText('4 puntos para subir un puesto')).toBeInTheDocument();
    expect(screen.getByText('18 puntos para el podio')).toBeInTheDocument();
  });

  it('first place leads, second is on the podium', () => {
    const { unmount } = card(me({ rank: 1, score: 99, toNext: null, podiumGap: 0 }));
    expect(screen.getByText('¡Vas en cabeza!')).toBeInTheDocument();
    expect(screen.queryByText('Estás en el podio')).not.toBeInTheDocument();
    unmount();
    card(me({ rank: 2, score: 80, toNext: 1, podiumGap: 0 }));
    expect(screen.getByText('Estás en el podio')).toBeInTheDocument();
    expect(screen.getByText('1 punto para subir un puesto')).toBeInTheDocument();
  });

  it('not eligible: "not ranked yet" and the hint of the category', () => {
    const notEligible = me({ score: 12, breakdown: { counts: { activeDay: 3 }, points: { activeDay: 6 }, eligible: false } });
    const { unmount } = card(notEligible);
    expect(screen.getByText('Aún sin posición')).toBeInTheDocument();
    expect(screen.getByText(es.rankings.me.hint.general)).toBeInTheDocument();
    unmount();
    card(notEligible, { category: 'organizers' });
    expect(screen.getByText(es.rankings.me.hint.organizers)).toBeInTheDocument();
  });

  it('not eligible with the API minimums: the hint says the numbers (plurals), generic text without them', () => {
    const notEligible = me({ score: 0, breakdown: { counts: {}, points: {}, eligible: false } });
    const hint = () => screen.getByTestId('my-month-message').textContent;
    const a = card(notEligible, { eligibility: { minMeetups: 1, minActiveDays: 1 } });
    expect(hint()).toBe('Para tener posición, ve al menos a una cita este mes y entra en la app al menos un día.');
    a.unmount();
    const b = card(notEligible, { eligibility: { minMeetups: 3, minActiveDays: 5 } });
    expect(hint()).toBe('Para tener posición, ve al menos a 3 citas este mes y entra en la app al menos 5 días.');
    expect(screen.queryByText(es.rankings.me.hint.general)).not.toBeInTheDocument();
    b.unmount();
    const c = card(notEligible, { category: 'organizers', eligibility: { minMeetups: 2, minActiveDays: 0 } });
    expect(hint()).toBe('Para tener posición, organiza al menos 2 citas que se celebren con al menos otra persona.');
    c.unmount();
    // Older API (no eligibility): the generic hint.
    card(notEligible, { category: 'organizers' });
    expect(hint()).toBe(es.rankings.me.hint.organizers);
  });

  it('eligible without points and closed months', () => {
    const { unmount } = card(me({ breakdown: { counts: {}, points: {}, eligible: true } }));
    expect(screen.getByText(es.rankings.me.hint.noPoints)).toBeInTheDocument();
    unmount();
    card(me(), { isFinal: true });
    expect(screen.getByText('Sin posición ese mes')).toBeInTheDocument();
    expect(screen.queryByText(es.rankings.me.hint.general)).not.toBeInTheDocument();
  });

  it('excluded: explanation only, no points or breakdown', () => {
    card(me({ excluded: true, score: 30, breakdown: { counts: {}, points: {}, eligible: true } }));
    expect(screen.getByText(es.rankings.me.excluded)).toBeInTheDocument();
    expect(screen.queryByText('30 puntos')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: es.rankings.me.breakdown.show })).not.toBeInTheDocument();
  });

  it('per-sport breakdown marks the signals that only count in All', () => {
    card(
      me({
        rank: 3,
        score: 26,
        podiumGap: 0,
        toNext: 2,
        breakdown: { counts: { meetupAttended: 2, noShow: 1, friendship: 4 }, points: { meetupAttended: 20, noShow: -8 }, eligible: true },
      }),
      { sport: 'trail' }
    );
    const toggle = screen.getByRole('button', { name: es.rankings.me.breakdown.show });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const rowOf = (signal: string) => document.querySelector(`[data-signal="${signal}"]`) as HTMLElement;
    expect(within(rowOf('meetupAttended')).getByText('+20')).toBeInTheDocument();
    expect(within(rowOf('noShow')).getByText('-8')).toBeInTheDocument();
    expect(within(rowOf('friendship')).getByText('Solo en Todos')).toBeInTheDocument();
    expect(within(rowOf('activeDay')).getByText('Solo en Todos')).toBeInTheDocument();
    expect(within(rowOf('comment')).queryByText('Solo en Todos')).not.toBeInTheDocument();
    expect(screen.getByTestId('only-all-note')).toHaveTextContent(es.rankings.me.breakdown.onlyAllNote);
  });
});

describe('Rankings page', () => {
  it('fetches the list from the URL query and keeps it in tab, chip and period links', async () => {
    nav.search = 'category=organizers&sport=trail&period=2026-10';
    route(() => ok(rankingList({ category: 'organizers', sport: 'trail', period: '2026-10', isFinal: true })));
    render(withIntl(<RankingsView />));

    await waitFor(() =>
      expect(listCalls()).toEqual(['/api/private/rankings?period=2026-10&category=organizers&sport=trail&limit=50'])
    );
    const tabs = screen.getByRole('navigation', { name: es.rankings.categories.label });
    expect(within(tabs).getByRole('link', { name: 'Organización' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Interacción' })).toHaveAttribute(
      'href',
      '/es/private/rankings?sport=trail&period=2026-10'
    );

    const chips = screen.getByRole('navigation', { name: es.rankings.sportFilter });
    expect(within(chips).getAllByRole('link')).toHaveLength(SPORT_SLUGS.length + 1);
    expect(within(chips).getByRole('link', { name: 'Todos' })).toHaveAttribute(
      'href',
      '/es/private/rankings?category=organizers&period=2026-10'
    );
    expect(within(chips).getByRole('link', { name: es.sports.running.name })).toHaveAttribute(
      'href',
      '/es/private/rankings?category=organizers&sport=running&period=2026-10'
    );
    expect(within(chips).getByRole('link', { name: es.sports.trail.name })).toHaveAttribute('aria-current', 'page');

    expect(await screen.findByTestId('ranking-status')).toHaveTextContent('Mes cerrado: posiciones definitivas');
  });

  it('lists the months (this month first, closed ones marked) and switches period in the URL', async () => {
    route(() => ok(rankingList()));
    render(withIntl(<RankingsView />));
    const select = screen.getByLabelText('Mes') as HTMLSelectElement;
    await waitFor(() => expect(select.options).toHaveLength(2));
    expect([...select.options].map((o) => o.textContent)).toEqual(['Este mes', 'Octubre de 2026 · cerrado']);
    expect(select.value).toBe('current');
    expect(await screen.findByTestId('ranking-status')).toHaveTextContent(/^Actualizado hace 5 minutos$/);

    fireEvent.change(select, { target: { value: '2026-10' } });
    expect(nav.replace).toHaveBeenCalledWith('/es/private/rankings?period=2026-10', { scroll: false });
  });

  it('renders the podium and the rows with skipped ranks as given, highlighting me', async () => {
    route(() =>
      ok(
        rankingList({
          items: [row(1, 120, 'Ana García'), row(3, 80, 'Luis Pérez'), row(4, 60, 'Yo Mismo', ME_ID), row(6, 20, 'Marta Ruiz')],
          me: me({ rank: 4, score: 60, toNext: 20, podiumGap: 20 }),
        })
      )
    );
    render(withIntl(<RankingsView />));
    const podium = await screen.findByTestId('ranking-podium');
    expect([...podium.querySelectorAll('li')].map((li) => li.getAttribute('data-rank'))).toEqual(['1', '3']);
    const first = within(podium).getByRole('link', { name: 'Posición 1: Ana García, 120 puntos' });
    expect(first).toHaveAttribute('href', `/es/private/users/${userId(1)}`);
    expect(within(podium).getByRole('link', { name: 'Posición 3: Luis Pérez, 80 puntos' })).toBeInTheDocument();

    const rows = screen.getByTestId('ranking-rows');
    expect([...rows.querySelectorAll('li')].map((li) => li.getAttribute('data-rank'))).toEqual(['4', '6']);
    const mine = within(rows).getByRole('link', { name: 'Posición 4: tú, 60 puntos' });
    expect(mine.className).toContain('bg-primary-soft');
    expect(within(rows).getByRole('link', { name: 'Posición 6: Marta Ruiz, 20 puntos' })).toHaveAttribute(
      'href',
      `/es/private/users/${userId(6)}`
    );
    expect(screen.getByText('N.º 4')).toBeInTheDocument();
  });

  it('passes the API eligibility to the "how to get ranked" hint', async () => {
    route(() => ok(rankingList({ eligibility: { minMeetups: 2, minActiveDays: 3 } })));
    render(withIntl(<RankingsView />));
    expect(
      await screen.findByText('Para tener posición, ve al menos a 2 citas este mes y entra en la app al menos 3 días.')
    ).toBeInTheDocument();
  });

  it('empty month: empty state and my card; closed month without CTA', async () => {
    route(() => ok(rankingList()));
    const { unmount } = render(withIntl(<RankingsView />));
    expect(await screen.findByRole('heading', { name: es.rankings.empty.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: es.rankings.empty.cta })).toHaveAttribute('href', '/es/private/meetups');
    expect(screen.getByText('Aún sin posición')).toBeInTheDocument();
    unmount();

    nav.search = 'period=2026-10';
    route(() => ok(rankingList({ period: '2026-10', isFinal: true })));
    render(withIntl(<RankingsView />));
    expect(await screen.findByText(es.rankings.empty.bodyFinal)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: es.rankings.empty.cta })).not.toBeInTheDocument();
  });

  it('shows an error with retry, and the page still works without periods', async () => {
    let calls = 0;
    route(
      () => (++calls === 1 ? fail(500) : ok(rankingList({ items: [row(1, 10, 'Ana García')] }))),
      () => fail(500)
    );
    render(withIntl(<RankingsView />));
    expect(await screen.findByRole('heading', { name: es.rankings.errorTitle })).toBeInTheDocument();
    expect((screen.getByLabelText('Mes') as HTMLSelectElement).options).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('link', { name: 'Posición 1: Ana García, 10 puntos' })).toBeInTheDocument();
  });
});

describe('Ranking badges', () => {
  const BADGES: RankingBadge[] = [
    { period: '2026-10', category: 'general', sport: 'trail', rank: 1 },
    { period: '2026-09', category: 'organizers', sport: 'all', rank: 3 },
  ];

  it('renders one medal per badge with category, sport and localized month', async () => {
    api.mockResolvedValue(ok(BADGES));
    render(withIntl(<RankingBadges userId={userId(7)} />));
    const section = await screen.findByTestId('ranking-badges');
    expect(api).toHaveBeenCalledWith(`/api/private/rankings/badges?userId=${userId(7)}`);
    expect(within(section).getByRole('heading', { name: 'Medallas' })).toBeInTheDocument();
    const items = within(section).getAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('data-badge'))).toEqual(['gold', 'bronze']);
    expect(items[0]).toHaveTextContent(/^Oro: Interacción · Trail · oct 2026$/);
    expect(items[1]).toHaveTextContent(/^Bronce: Organización · sept 2026$/);
    expect(items[0]!.querySelector('svg')).not.toBeNull();
  });

  it('asks for my own badges without userId', async () => {
    api.mockResolvedValue(ok([]));
    render(withIntl(<RankingBadges />));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/private/rankings/badges'));
    expect(screen.queryByTestId('ranking-badges')).not.toBeInTheDocument();
  });

  it('stays hidden on 404', async () => {
    api.mockResolvedValue(fail(404, 'user_not_available'));
    render(withIntl(<RankingBadges userId={userId(8)} />));
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.queryByTestId('ranking-badges')).not.toBeInTheDocument();
  });
});

describe('Explore ranking teaser', () => {
  it('shows my position this month', async () => {
    api.mockResolvedValue(ok(rankingList({ me: me({ rank: 7, score: 42 }) })));
    render(withIntl(<RankingTeaser />));
    const teaser = await screen.findByTestId('ranking-teaser');
    expect(api).toHaveBeenCalledWith('/api/private/rankings?period=current&category=general&sport=all&limit=3');
    expect(teaser).toHaveAttribute('href', '/es/private/rankings');
    expect(teaser).toHaveTextContent('Vas n.º 7 este mes');
    expect(teaser).toHaveTextContent('Llevas 42 puntos.');
  });

  it('without a position: a CTA to the rankings', async () => {
    api.mockResolvedValue(ok(rankingList()));
    render(withIntl(<RankingTeaser />));
    expect(await screen.findByRole('link', { name: es.rankings.teaser.cta })).toHaveAttribute('href', '/es/private/rankings');
    expect(screen.getByText(es.rankings.teaser.unranked)).toBeInTheDocument();
  });

  it('error with retry', async () => {
    api.mockResolvedValueOnce(fail(500)).mockResolvedValueOnce(ok(rankingList({ me: me({ rank: 2, score: 9 }) })));
    render(withIntl(<RankingTeaser />));
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Vas n.º 2 este mes')).toBeInTheDocument();
  });
});
