import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RoutesPage from '@/app/routes/page';
import { calls, expectOnlyWebadminCalls, fail, mockFetch, ok, page, route, signIn } from './group-fixtures';

const ROUTE_ID = '11111111-1111-4111-8111-111111111111';
const PATH_BASE = `routes/${ROUTE_ID}/mabc-0123456789abcdef`;

const adminRoute = (overrides: Record<string, unknown> = {}) => ({
  id: ROUTE_ID,
  slug: 'monte-alba',
  title: 'Monte Alba',
  municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
  distanceKm: 12.5,
  elevationGainM: 640,
  elevationLossM: 630,
  maxAltitudeM: 410,
  minAltitudeM: 20,
  routeType: 'circular',
  difficulty: 'intermediate',
  terrain: ['trail'],
  sports: [
    { sport: 'trail', estimatedMinutes: 132, estimateIsManual: false },
    { sport: 'trekking', estimatedMinutes: 200, estimateIsManual: true },
  ],
  mainImagePathBase: PATH_BASE,
  hasGpx: true,
  isPublished: true,
  createdAt: '2026-11-20T08:00:00.000Z',
  distanceFromKm: null,
  createdBy: { userId: 'u1', name: 'Ana' },
  deletedAt: null,
  meetupsCount: 2,
  groupsCount: 1,
  updatedAt: '2026-11-21T08:00:00.000Z',
  ...overrides,
});

const detail = (overrides: Record<string, unknown> = {}) => ({
  ...adminRoute(),
  description: 'Subida por el castro',
  url: null,
  polyline: [
    [42.2, -8.7],
    [42.21, -8.71],
  ],
  pointsCount: 1234,
  mapImagePathBase: PATH_BASE,
  gpxUrl: `/uploads/files/routes/${ROUTE_ID}/abc.gpx`,
  gpxOriginalName: 'alba.gpx',
  images: [],
  ...overrides,
});

const listRoute = route('GET', /^\/api\/webadmin\/routes\?/, () => ok(page([adminRoute()])));
const detailRoute = (d = detail()) => route('GET', new RegExp(`^/api/webadmin/routes/${ROUTE_ID}$`), () => ok(d));
const patches = (fetchMock: ReturnType<typeof mockFetch>) => calls(fetchMock).filter((c) => c.method === 'PATCH');

async function openRoute() {
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir Monte Alba' }));
  return screen.findByLabelText('Título');
}

describe('RoutesPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('lists routes and refetches with search and status', async () => {
    const fetchMock = mockFetch(listRoute);
    render(<RoutesPage />);
    expect(await screen.findByText('monte-alba')).toBeInTheDocument();
    expect(calls(fetchMock)[0].url).toBe('/api/webadmin/routes?limit=25&offset=0');
    expect(screen.getByText('12,5 km')).toBeInTheDocument();
    expect(screen.getByText('Publicada')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('2 / 1')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: ' alba ' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'deleted' } });
    await waitFor(() =>
      expect(calls(fetchMock).map((c) => c.url)).toContain('/api/webadmin/routes?limit=25&offset=0&search=alba&status=deleted')
    );
  });

  it('shows chips for unpublished and deleted routes', async () => {
    mockFetch(
      route('GET', /^\/api\/webadmin\/routes\?/, () =>
        ok(page([adminRoute({ isPublished: false }), adminRoute({ id: 'r2', slug: 'b', deletedAt: '2026-11-22T08:00:00.000Z' })]))
      )
    );
    render(<RoutesPage />);
    expect(await screen.findByText('No publicada')).toBeInTheDocument();
    expect(screen.getByText('Borrada')).toBeInTheDocument();
  });

  it('confirms before unpublishing and PATCHes only isPublished', async () => {
    const fetchMock = mockFetch(
      listRoute,
      detailRoute(),
      route('PATCH', /routes\/1111/, () => ok(detail({ isPublished: false })))
    );
    render(<RoutesPage />);
    await openRoute();
    fireEvent.click(screen.getByRole('button', { name: 'Despublicar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(patches(fetchMock)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Despublicar' }));

    await waitFor(() => expect(patches(fetchMock)).toHaveLength(1));
    expect(patches(fetchMock)[0]).toMatchObject({ url: `/api/webadmin/routes/${ROUTE_ID}`, body: { isPublished: false } });
    expect(await screen.findByRole('button', { name: 'Publicar' })).toBeInTheDocument();
  });

  it('sends only the changed fields and shows the backend field error', async () => {
    const fetchMock = mockFetch(
      listRoute,
      detailRoute(),
      route('PATCH', /routes\/1111/, () => fail('Invalid route data', 400, { field: 'title', code: 'too_short' }))
    );
    render(<RoutesPage />);
    const title = await openRoute();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();

    fireEvent.change(title, { target: { value: 'Monte Alba por el castro' } });
    fireEvent.change(screen.getByLabelText('Tipo de ruta'), { target: { value: 'out_and_back' } });
    fireEvent.change(screen.getByLabelText('Minutos (Trail)'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('Minutos (Trekking)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Demasiado corto (mínimo 3 caracteres).')).toBeInTheDocument();
    expect(patches(fetchMock)[0].body).toEqual({
      title: 'Monte Alba por el castro',
      routeType: 'out_and_back',
      estimatedMinutes: { trail: 150, trekking: null },
    });
  });

  it('validates with parseRoutePayload before sending', async () => {
    const fetchMock = mockFetch(listRoute, detailRoute());
    render(<RoutesPage />);
    await openRoute();
    fireEvent.change(screen.getByLabelText('Enlace externo'), { target: { value: 'ftp://x.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Debe ser una URL http:// o https://.')).toBeInTheDocument();
    expect(patches(fetchMock)).toHaveLength(0);
  });

  it('GPX routes show read-only stats with a download link and no stat inputs', async () => {
    mockFetch(listRoute, detailRoute());
    render(<RoutesPage />);
    await openRoute();
    expect(screen.queryByLabelText('Distancia (km)')).not.toBeInTheDocument();
    expect(screen.getByText(/salen del archivo y no se editan/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /descargar/i })).toHaveAttribute('href', `/uploads/files/routes/${ROUTE_ID}/abc.gpx`);
  });

  it('manual routes edit their stats', async () => {
    const manual = detail({ hasGpx: false, gpxUrl: null, gpxOriginalName: null, polyline: null });
    const fetchMock = mockFetch(listRoute, detailRoute(manual), route('PATCH', /routes\/1111/, () => ok(manual)));
    render(<RoutesPage />);
    await openRoute();
    expect(screen.getByText('No')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Distancia (km)'), { target: { value: '13,2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(patches(fetchMock)).toHaveLength(1));
    expect(patches(fetchMock)[0].body).toEqual({ distanceKm: 13.2 });
  });

  it('asks before closing the panel with unsaved changes', async () => {
    mockFetch(listRoute, detailRoute());
    render(<RoutesPage />);
    const title = await openRoute();
    fireEvent.change(title, { target: { value: 'Otro título' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ruta' }));

    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Título')).toHaveValue('Otro título');

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ruta' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.queryByLabelText('Título')).not.toBeInTheDocument());
  });

  it('closes a clean panel without asking', async () => {
    mockFetch(listRoute, detailRoute());
    render(<RoutesPage />);
    await openRoute();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ruta' }));
    await waitFor(() => expect(screen.queryByLabelText('Título')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('on 409 route_in_use explains it and unpublishes in one click', async () => {
    const fetchMock = mockFetch(
      listRoute,
      detailRoute(),
      route('DELETE', /routes\/1111/, () =>
        fail('Not allowed in the current state', 409, { reason: 'route_in_use', meetups: 3, series: 1 })
      ),
      route('PATCH', /routes\/1111/, () => ok(detail({ isPublished: false })))
    );
    render(<RoutesPage />);
    await openRoute();
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Borrar' }));

    const alert = await screen.findByText('Usada en 3 citas y 1 serie: despublícala en lugar de borrarla.');
    const box = alert.closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(box).getByRole('button', { name: 'Despublicar' }));
    await waitFor(() => expect(patches(fetchMock)).toHaveLength(1));
    expect(patches(fetchMock)[0].body).toEqual({ isPublished: false });
    await waitFor(() => expect(screen.queryByText(/despublícala en lugar de borrarla/)).not.toBeInTheDocument());
  });

  it('deletes an unused route and closes the panel', async () => {
    const fetchMock = mockFetch(listRoute, detailRoute(), route('DELETE', /routes\/1111/, () => ok({ id: ROUTE_ID, deleted: true })));
    render(<RoutesPage />);
    await openRoute();
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Borrar' }));
    await waitFor(() => expect(screen.queryByLabelText('Título')).not.toBeInTheDocument());
    expect(calls(fetchMock).find((c) => c.method === 'DELETE')!.url).toBe(`/api/webadmin/routes/${ROUTE_ID}`);
  });

  it('deleted routes cannot be edited or published', async () => {
    mockFetch(listRoute, detailRoute(detail({ deletedAt: '2026-11-22T08:00:00.000Z' })));
    render(<RoutesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir Monte Alba' }));
    expect(await screen.findByText(/ya no se puede editar ni publicar/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Título')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Despublicar' })).not.toBeInTheDocument();
  });
});
