import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RANKING_DEFAULT_CONFIG, rankingPeriodOf, shiftRankingPeriod } from '@rutamigo/config';
import RankingsPage from '@/app/rankings/page';
import { calls, expectOnlyWebadminCalls, fail, mockFetch, ok, route, signIn } from './group-fixtures';

const row = (overrides: Record<string, unknown> = {}) => ({
  rank: 1,
  score: 46,
  userId: 'u1',
  name: 'Ana',
  email: 'ana@example.com',
  isActive: true,
  excluded: false,
  breakdown: {
    counts: { meetupAttended: 3, comment: 40 },
    points: { meetupAttended: 30, comment: 30 },
    eligible: true,
  },
  updatedAt: '2026-11-20T08:00:00.000Z',
  ...overrides,
});

const list = (items: unknown[], overrides: Record<string, unknown> = {}) => ({
  period: rankingPeriodOf(new Date()),
  category: 'general',
  sport: 'all',
  isFinal: false,
  refreshedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  items,
  total: items.length,
  limit: 50,
  offset: 0,
  ...overrides,
});

const sports = [
  { slug: 'trail', name: { es: 'Trail', en: 'Trail', fr: 'Trail' } },
  { slug: 'running', name: { es: 'Running', en: 'Running', fr: 'Running' } },
];

const sportsRoute = route('GET', /^\/api\/webadmin\/sports$/, () => ok(sports));
const listRoute = route('GET', /^\/api\/webadmin\/rankings\?/, () =>
  ok(list([row(), row({ userId: 'u2', name: 'Luis', rank: null, score: 3, isActive: false, excluded: true })]))
);
const configState = (config = RANKING_DEFAULT_CONFIG) => ({
  config,
  defaults: RANKING_DEFAULT_CONFIG,
  updatedAt: null,
});
const configRoute = route('GET', /^\/api\/webadmin\/rankings\/config$/, () => ok(configState()));

describe('RankingsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('loads the current month and refetches with the filters', async () => {
    const fetchMock = mockFetch(sportsRoute, listRoute);
    render(<RankingsPage />);
    expect(await screen.findByText('Ana')).toBeInTheDocument();
    const current = rankingPeriodOf(new Date());
    expect(calls(fetchMock).map((c) => c.url)).toContain(
      `/api/webadmin/rankings?period=${current}&category=general&sport=all&limit=50&offset=0`
    );
    expect(screen.getByText(/Abierto · actualizado hace 5 minutos/)).toBeInTheDocument();
    // Unranked row shows a dash plus its chips.
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('Excluido')).toBeInTheDocument();
    expect(screen.getByText('Inactivo')).toBeInTheDocument();

    const previous = shiftRankingPeriod(current, -1);
    fireEvent.change(screen.getByLabelText('Mes'), { target: { value: previous } });
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'organizers' } });
    await screen.findByRole('option', { name: 'Trail' });
    fireEvent.change(screen.getByLabelText('Deporte'), { target: { value: 'trail' } });
    await waitFor(() =>
      expect(calls(fetchMock).map((c) => c.url)).toContain(
        `/api/webadmin/rankings?period=${previous}&category=organizers&sport=trail&limit=50&offset=0`
      )
    );
  });

  it('shows "Mes cerrado" for a finalized month', async () => {
    mockFetch(route('GET', /^\/api\/webadmin\/rankings\?/, () => ok(list([row()], { isFinal: true }))));
    render(<RankingsPage />);
    expect(await screen.findByText('Mes cerrado')).toBeInTheDocument();
  });

  it('expands the breakdown with Spanish signal labels', async () => {
    mockFetch(sportsRoute, listRoute);
    render(<RankingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desglose de Ana' }));
    const table = screen.getByRole('table', { name: 'Desglose de puntos de Ana' });
    const comment = within(table).getByText('Comentario').closest('tr')!;
    expect(within(comment).getByText('40')).toBeInTheDocument();
    expect(within(comment).getByText('30')).toBeInTheDocument();
    expect(within(table).getByText('Asistencia confirmada')).toBeInTheDocument();
    expect(within(table).getByText('Día activo')).toBeInTheDocument();
  });

  it('excludes a user after confirming and reloads', async () => {
    const fetchMock = mockFetch(
      sportsRoute,
      listRoute,
      route('PATCH', /^\/api\/webadmin\/users\/u1\/ranking$/, () => ok({ userId: 'u1', exclude: true }))
    );
    render(<RankingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir del ranking' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls(fetchMock).find((c) => c.method === 'PATCH')!;
    expect(patch.url).toBe('/api/webadmin/users/u1/ranking');
    expect(patch.body).toEqual({ exclude: true });
    await waitFor(() => expect(calls(fetchMock).filter((c) => c.url.startsWith('/api/webadmin/rankings?'))).toHaveLength(2));
  });

  it('refreshes the open months and shows the results', async () => {
    let resolve: (r: Response) => void = () => {};
    // The POST stays pending until `resolve` so the disabled state can be checked.
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (init?.method === 'POST') return new Promise<Response>((r) => (resolve = r));
      if (url.startsWith('/api/webadmin/rankings?')) return ok(list([row()]));
      return ok(sports);
    });
    render(<RankingsPage />);
    await screen.findByText('Ana');
    const button = screen.getByRole('button', { name: 'Recalcular ahora' });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());

    const current = rankingPeriodOf(new Date());
    resolve(
      ok({
        results: [
          { period: current, category: 'general', status: 'refreshed', rows: 12, ranked: 8, removed: 1 },
          { period: current, category: 'organizers', status: 'finalized', rows: 4, ranked: 2, removed: 0 },
        ],
      })
    );
    expect(await screen.findByText(/12 filas, 8 con posición, 1 eliminadas/)).toBeInTheDocument();
    expect(screen.getByText(/Recalculado y cerrado/)).toBeInTheDocument();
    const post = calls(fetchMock).find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/webadmin/rankings/refresh');
    expect(post.body).toBeUndefined();
    expect(button).not.toBeDisabled();
  });

  it('refreshes only the selected month when asked', async () => {
    const fetchMock = mockFetch(
      sportsRoute,
      listRoute,
      route('POST', /^\/api\/webadmin\/rankings\/refresh$/, () => ok({ results: [] }))
    );
    render(<RankingsPage />);
    await screen.findByText('Ana');
    fireEvent.click(screen.getByRole('checkbox', { name: /^Solo / }));
    fireEvent.click(screen.getByRole('button', { name: 'Recalcular ahora' }));
    expect(await screen.findByText('No había meses que recalcular.')).toBeInTheDocument();
    expect(calls(fetchMock).find((c) => c.method === 'POST')!.body).toEqual({ period: rankingPeriodOf(new Date()) });
  });

  describe('scoring config', () => {
    const openConfig = async () => {
      render(<RankingsPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Configuración de puntuación' }));
      return screen.findByLabelText('Peso · Comentario');
    };

    it('validates penalties ≤ 0 and integers before sending', async () => {
      const fetchMock = mockFetch(sportsRoute, listRoute, configRoute);
      await openConfig();
      fireEvent.change(screen.getByLabelText('Peso · No presentado'), { target: { value: '5' } });
      fireEvent.change(screen.getByLabelText('Peso · Comentario'), { target: { value: '1.5' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));

      expect(await screen.findByText(/Es una penalización: debe ser ≤ 0/)).toBeInTheDocument();
      expect(screen.getByText('Debe ser un número entero.')).toBeInTheDocument();
      expect(screen.getByLabelText('Peso · No presentado')).toHaveAttribute('aria-invalid', 'true');
      expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(false);
    });

    it('sends only the changed fields and resets to defaults', async () => {
      const custom = {
        ...RANKING_DEFAULT_CONFIG,
        general: { ...RANKING_DEFAULT_CONFIG.general, photo: { weight: 4, cap: 10 } },
      };
      const fetchMock = mockFetch(
        sportsRoute,
        listRoute,
        route('GET', /^\/api\/webadmin\/rankings\/config$/, () => ok(configState(custom))),
        route('PATCH', /^\/api\/webadmin\/rankings\/config$/, () => ok(configState()))
      );
      await openConfig();
      expect(screen.getByLabelText('Peso · Foto')).toHaveValue('4');
      fireEvent.click(screen.getByRole('button', { name: 'Restablecer Peso · Foto' }));
      expect(screen.getByLabelText('Peso · Foto')).toHaveValue('2');
      fireEvent.change(screen.getByLabelText('Tope · Comentario'), { target: { value: '' } });
      fireEvent.change(screen.getByLabelText('Citas mínimas'), { target: { value: '2' } });
      expect(screen.getByText('Hay cambios sin guardar')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));

      await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(true));
      expect(calls(fetchMock).find((c) => c.method === 'PATCH')!.body).toEqual({
        general: { comment: { cap: null }, photo: { weight: 2 } },
        eligibility: { minMeetups: 2 },
      });
    });

    it('shows the backend field error under its input', async () => {
      mockFetch(
        sportsRoute,
        listRoute,
        configRoute,
        route('PATCH', /^\/api\/webadmin\/rankings\/config$/, () =>
          fail('Invalid ranking config', 400, { field: 'organizers.participant.cap', code: 'out_of_range' })
        )
      );
      await openConfig();
      fireEvent.change(screen.getByLabelText('Tope · Participante'), { target: { value: '200' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
      const error = await screen.findByText('Entre 1 y 1000, o vacío para no poner tope.');
      expect(screen.getByLabelText('Tope · Participante')).toHaveAttribute('aria-describedby', error.id);
    });

    it('asks before closing with unsaved changes', async () => {
      mockFetch(sportsRoute, listRoute, configRoute);
      await openConfig();
      fireEvent.change(screen.getByLabelText('Peso · Comentario'), { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      const dialog = await screen.findByRole('alertdialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Descartar' }));
      await waitFor(() => expect(screen.queryByLabelText('Peso · Comentario')).not.toBeInTheDocument());
    });
  });
});
