import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CursorPage, GroupRouteList, PublicRouteDetail, RouteDetail, RouteSummary } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, publicApi, type ApiResult } from '@/lib/api';
import {
  GPX_ACCEPT,
  changedRouteBody,
  checkGpxFile,
  emptyRouteDraft,
  estimatePlaceholder,
  normalizeGpxFile,
  routeApiError,
  routeCreatePayload,
  routeDetailToDraft,
  routeRequestInit,
  routeSearchParams,
  routeUpdatePayload,
  validateRouteDraft,
  ROUTE_FILTER_DEFAULTS,
} from '@/lib/routes';
import { draftToBody, emptyMeetupDraft, toDraftRoute, withRoute } from '@/lib/meetup-draft';
import { RouteForm } from '@/components/routes/form/RouteForm';
import { GroupRoutesSection } from '@/components/routes/GroupRoutesSection';
import { MeetupRouteField } from '@/components/meetups/form/MeetupRouteField';
import { LeafletRouteMap, ROUTE_FIT_PADDING, routeBounds } from '@/components/map/LeafletRouteMap';
import { ReadyRoute } from '@/app/[locale]/private/routes/[slug]/RouteView';
import { NewMeetupWizard } from '@/app/[locale]/private/meetups/new/NewMeetupWizard';
import { PublicRouteView } from '@/app/[locale]/routes/[slug]/PublicRouteView';
import { PublicRoutesView } from '@/app/[locale]/routes/PublicRoutesView';
import sitemap from '@/app/sitemap';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '', pathname: '/es/private/routes', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    status: 'ready',
    user: { id: 'viewer' },
    profile: {
      name: 'Vera Viewer',
      municipality: { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 },
      sports: [{ sport: 'running', level: 'intermediate', disciplines: [], paceSecPerKm: 330, attributes: {}, isPrimary: true }],
    },
  }),
}));

const leaflet = vi.hoisted(() => {
  const map = {
    on: vi.fn(),
    remove: vi.fn(),
    setView: vi.fn(),
    fitBounds: vi.fn(),
    getCenter: vi.fn(() => ({ lat: 40, lng: -3 })),
    getContainer: vi.fn(() => document.createElement('div')),
  };
  const layer = () => ({ addTo: vi.fn(function (this: unknown) { return this; }), remove: vi.fn() });
  return {
    map,
    L: {
      map: vi.fn(() => map),
      tileLayer: vi.fn(() => layer()),
      marker: vi.fn(() => layer()),
      circle: vi.fn(() => layer()),
      polyline: vi.fn(() => layer()),
      divIcon: vi.fn(() => ({})),
    },
  };
});
vi.mock('leaflet', () => ({ default: leaflet.L }));

const api = vi.mocked(privateApi);
const pub = vi.mocked(publicApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown): ApiResult<never> => ({ ok: false, error: 'Error', status, details });
const page = <T,>(items: T[]): ApiResult<CursorPage<T>> => ok({ items, nextCursor: null });

let intlErrors: string[] = [];
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid" onError={(e) => intlErrors.push(e.message)}>
    {children}
  </NextIntlClientProvider>
);

const ROUTE_ID = '9b2f6c1e-3d4a-4b5c-8d9e-0f1a2b3c4d5e';
const GROUP_ID = '3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

function summary(extra: Partial<RouteSummary> = {}): RouteSummary {
  return {
    id: ROUTE_ID,
    slug: 'vuelta-al-embalse-9b2f6c1e',
    title: 'Vuelta al embalse',
    municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' },
    distanceKm: 12.5,
    elevationGainM: 640,
    elevationLossM: 610,
    maxAltitudeM: 1450,
    minAltitudeM: 980,
    routeType: 'circular',
    difficulty: 'intermediate',
    terrain: ['trail'],
    sports: [{ sport: 'trail', estimatedMinutes: 150, estimateIsManual: false }],
    mainImagePathBase: null,
    hasGpx: true,
    isPublished: true,
    createdAt: '2026-11-01T10:00:00.000Z',
    distanceFromKm: null,
    ...extra,
  };
}

function detail(extra: Partial<RouteDetail> = {}): RouteDetail {
  return {
    ...summary(),
    description: null,
    url: null,
    startLatitude: 40.5,
    startLongitude: -3.9,
    endLatitude: 40.5,
    endLongitude: -3.9,
    bbox: { minLatitude: 40.4, minLongitude: -4, maxLatitude: 40.6, maxLongitude: -3.8 },
    polyline: [
      [40.5, -3.9],
      [40.6, -3.8],
      [40.5, -3.9],
    ],
    pointsCount: 1200,
    mapImagePathBase: null,
    gpxUrl: '/uploads/files/routes/x/y.gpx',
    gpxOriginalName: 'embalse.gpx',
    updatedAt: '2026-11-01T10:00:00.000Z',
    createdBy: { userId: 'viewer', name: 'Vera Viewer', avatarPathBase: null, municipality: null, primarySport: 'trail' },
    images: [],
    groups: [],
    meetupsCount: 0,
    permissions: { canEdit: true, canDelete: true, canUploadImages: true },
    ...extra,
  };
}

const gpxFile = (name = 'embalse.gpx', content = '<?xml version="1.0"?><gpx></gpx>', type = 'application/gpx+xml') =>
  new File([content], name, { type });

beforeEach(() => {
  api.mockReset();
  pub.mockReset();
  pub.mockResolvedValue(ok([]) as never);
  Object.values(toasts).forEach((fn) => fn.mockClear());
  nav.search = '';
  nav.replace.mockClear();
  nav.push.mockClear();
  intlErrors = [];
  Object.values(leaflet.L).forEach((fn) => fn.mockClear());
  leaflet.map.fitBounds.mockClear();
});
afterEach(() => {
  expect(intlErrors).toEqual([]);
  sessionStorage.clear();
});

// ── GPX ────────────────────────────────────────────────────────────────────────

describe('GPX checks', () => {
  it('accepts GPX files, also Android ones without type or extension', async () => {
    expect(GPX_ACCEPT).toContain('.gpx');
    expect(GPX_ACCEPT).toContain('application/octet-stream');
    expect(await checkGpxFile(gpxFile())).toBe('ok');
    expect(await checkGpxFile(gpxFile('1000034', '﻿  <gpx>', '')).catch(() => 'x')).toBe('ok');
  });

  it('refuses another extension, an empty file, a too large one and non-XML content', async () => {
    expect(await checkGpxFile(gpxFile('track.kml'))).toBe('extension');
    expect(await checkGpxFile(gpxFile('track.gpx', ''))).toBe('empty');
    expect(await checkGpxFile(gpxFile('track.gpx', '<gpx>'.padEnd(200, ' ')), 100)).toBe('size');
    expect(await checkGpxFile(gpxFile('track.gpx', 'PK\u0003\u0004 zip'))).toBe('not_xml');
  });

  it('normalises a file without extension or type to <name>.gpx', () => {
    const fixed = normalizeGpxFile(gpxFile('1000034', '<gpx/>', ''));
    expect(fixed.name).toBe('1000034.gpx');
    expect(fixed.type).toBe('application/gpx+xml');
    const already = gpxFile();
    expect(normalizeGpxFile(already)).toBe(already);
  });

  it('maps backend GPX codes (and a bare 413) to translated messages', () => {
    for (const code of ['required', 'too_many', 'too_large', 'invalid_file', 'gpx_no_points', 'gpx_too_many_points'] as const) {
      expect(routeApiError(fail(400, { field: 'gpx', code }))).toEqual({ kind: 'gpx', code });
      expect(es.routes.gpxErrors[code]).toBeTruthy();
    }
    expect(routeApiError(fail(413, { code: 'too_large' }))).toEqual({ kind: 'gpx', code: 'too_large' });
    expect(routeApiError(fail(400, { field: 'municipalityId', code: 'required' }))).toEqual({
      kind: 'field',
      error: { field: 'municipalityId', code: 'required' },
    });
    expect(routeApiError(fail(403, { reason: 'not_route_owner' }))).toEqual({ kind: 'general', key: 'notOwner' });
    expect(routeApiError(fail(409, { reason: 'group_routes_limit', max: 100 }))).toEqual({ kind: 'general', key: 'groupRoutesLimit', max: 100 });
  });
});

// ── Form logic ───────────────────────────────────────────────────────────────────

describe('route form logic', () => {
  it('a GPX route needs the file; town and stats are not asked', () => {
    const draft = { ...emptyRouteDraft({ sports: ['trail'] }), title: 'Vuelta' };
    expect(validateRouteDraft(draft, { gpxFile: null })).toEqual([{ field: 'gpx', code: 'required' }]);
    expect(validateRouteDraft(draft, { gpxFile: gpxFile() })).toEqual([]);
  });

  it('a manual route needs town and distance (parseRoutePayload) and collects several errors', () => {
    const draft = { ...emptyRouteDraft({ sports: [] }), source: 'manual' as const, title: 'V' };
    const errors = validateRouteDraft(draft, { gpxFile: null }).map((e) => `${e.field}:${e.code}`);
    expect(errors).toEqual(['title:too_short', 'sports:required', 'municipalityId:required', 'distanceKm:required']);
    const fine = { ...draft, title: 'Vuelta', sports: ['running' as const], municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' }, distanceKm: '8,5' };
    expect(validateRouteDraft(fine, { gpxFile: null })).toEqual([]);
  });

  it('the estimate placeholder comes from estimateMinutes; only typed estimates are manual', () => {
    const manual = { ...emptyRouteDraft({ sports: ['running'] }), source: 'manual' as const, distanceKm: '10', elevationGainM: '100' };
    expect(estimatePlaceholder('running', manual, { pendingGpx: false })).toBe(61);
    expect(estimatePlaceholder('trail', { ...manual, source: 'gpx' }, { pendingGpx: true })).toBeNull();
    expect(estimatePlaceholder('trail', { ...manual, source: 'gpx' }, { pendingGpx: false, stored: { distanceKm: 12.5, elevationGainM: 640 } })).toBe(132);

    const route = detail({
      sports: [
        { sport: 'trail', estimatedMinutes: 150, estimateIsManual: true },
        { sport: 'trekking', estimatedMinutes: 214, estimateIsManual: false },
      ],
    });
    expect(routeDetailToDraft(route).estimates).toEqual({ trail: '150' });
  });

  it('edit sends only what changed, never stats with a GPX, and null to go back to the automatic estimate', () => {
    const route = detail({ sports: [{ sport: 'trail', estimatedMinutes: 150, estimateIsManual: true }] });
    const original = routeDetailToDraft(route);
    const edited = { ...original, title: 'Vuelta larga', distanceKm: '99', estimates: { trail: '' } };
    const body = changedRouteBody(original, edited, { hasGpx: true });
    expect(body).toEqual({ title: 'Vuelta larga', estimatedMinutes: { trail: null } });
    expect(routeUpdatePayload({ distanceKm: 5 }, { hasGpx: true })).toEqual({ ok: false, errors: [{ field: 'distanceKm', code: 'not_applicable' }] });
    // A manual route sends its changed stats.
    const manual = routeDetailToDraft(detail({ hasGpx: false }));
    expect(changedRouteBody(manual, { ...manual, distanceKm: '13' }, { hasGpx: false })).toEqual({ distanceKm: '13' });
  });

  it('a manual route is sent as JSON with its stats and typed estimates', () => {
    const draft = {
      ...emptyRouteDraft({ sports: ['running'] }),
      source: 'manual' as const,
      title: 'Vuelta',
      municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' },
      distanceKm: '8,5',
      estimates: { running: '55' },
    };
    const payload = routeCreatePayload(draft, null)!;
    expect(payload).toMatchObject({ title: 'Vuelta', municipalityId: '28079', distanceKm: 8.5, estimatedMinutes: { running: 55 } });
    expect(routeRequestInit(payload, null, 'POST')).toEqual({ method: 'POST', json: payload });
    expect(routeCreatePayload({ ...draft, source: 'gpx' }, null)).toBeNull();
  });

  it('multipart with the GPX: lists repeated, estimates as JSON', () => {
    const file = gpxFile();
    const init = routeRequestInit({ title: 'V', sports: ['trail', 'trekking'], terrain: [], estimatedMinutes: { trail: 90 } }, file, 'POST');
    const form = init.body as FormData;
    expect(form.get('gpx')).toBeInstanceOf(File);
    expect(form.getAll('sports')).toEqual(['trail', 'trekking']);
    expect(form.get('terrain')).toBe('');
    expect(form.get('estimatedMinutes')).toBe('{"trail":90}');
    expect(routeRequestInit({ title: 'V' }, null, 'PATCH')).toEqual({ method: 'PATCH', json: { title: 'V' } });
  });

  it('search params: town or town + radius, distance range', () => {
    expect(routeSearchParams({ ...ROUTE_FILTER_DEFAULTS, municipality: '28079' })).toEqual({ municipalityId: '28079' });
    expect(routeSearchParams({ ...ROUTE_FILTER_DEFAULTS, municipality: '28079', radius: '25', distanceMin: '20', distanceMax: '5' }, 'mine')).toEqual({
      mine: 'true',
      near: '28079',
      radiusKm: '25',
      distanceMin: '5',
      distanceMax: '20',
    });
  });
});

// ── Form component ────────────────────────────────────────────────────────────────

describe('RouteForm', () => {
  it('creates from a GPX (multipart) and shows a backend GPX error by code', async () => {
    api.mockResolvedValueOnce(fail(400, { field: 'gpx', code: 'gpx_no_points' }) as never);
    const { container } = render(<RouteForm />, { wrapper });
    fireEvent.change(screen.getByLabelText(es.routes.form.title), { target: { value: 'Vuelta al embalse' } });
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [gpxFile('1000034', '<gpx/>', '')] } });
    expect(await screen.findByText('1000034.gpx')).toBeInTheDocument();
    expect(screen.getByTestId('stats-from-gpx')).toBeInTheDocument();
    expect(screen.queryByLabelText(es.routes.form.distance)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: es.routes.form.create }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    const [url, init] = api.mock.calls[0]!;
    expect(url).toBe('/api/private/routes');
    expect((init?.body as FormData).getAll('sports')).toEqual(['running']);
    expect(await screen.findByText(es.routes.gpxErrors.gpx_no_points)).toBeInTheDocument();
  });

  it('refuses a non-GPX file before uploading', async () => {
    const { container } = render(<RouteForm />, { wrapper });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [gpxFile('photo.jpg')] } });
    expect(await screen.findByText(es.routes.gpxErrors.extension)).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });

  it('shows "no town near the start" on the town field', async () => {
    api.mockResolvedValueOnce(fail(400, { field: 'municipalityId', code: 'required' }) as never);
    const { container } = render(<RouteForm />, { wrapper });
    fireEvent.change(screen.getByLabelText(es.routes.form.title), { target: { value: 'Vuelta al embalse' } });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [gpxFile()] } });
    await screen.findByText('embalse.gpx');
    fireEvent.click(screen.getByRole('button', { name: es.routes.form.create }));
    expect(await screen.findByText(es.routes.fieldErrors.municipalityNearby.replace('{km}', '30'))).toBeInTheDocument();
  });

  it('manual route: the stats are asked, the estimate placeholder follows them and typing makes it manual', async () => {
    render(<RouteForm />, { wrapper });
    fireEvent.click(screen.getByRole('radio', { name: es.routes.form.sourceManual }));
    fireEvent.change(screen.getByLabelText(es.routes.form.title), { target: { value: 'Vuelta' } });
    fireEvent.change(screen.getByLabelText(es.routes.form.distance), { target: { value: '10' } });
    const minutes = screen.getByLabelText('Running (minutos)');
    expect(minutes).toHaveAttribute('placeholder', '60');

    fireEvent.click(screen.getByRole('button', { name: es.routes.form.create }));
    expect(await screen.findByText(es.routes.fieldErrors.required)).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();

    fireEvent.change(minutes, { target: { value: '55' } });
    expect(screen.getByText(es.routes.form.estimateManual)).toBeInTheDocument();
  });

  it('edit: stats read-only with a GPX, PATCH with only the changed fields', async () => {
    api.mockResolvedValueOnce(ok(detail({ title: 'Vuelta larga' })) as never);
    render(<RouteForm route={detail()} />, { wrapper });
    expect(screen.getByTestId('stats-from-gpx')).toBeInTheDocument();
    expect(screen.queryByLabelText(es.routes.form.distance)).not.toBeInTheDocument();
    expect(screen.getByText('GPX actual: embalse.gpx')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(es.routes.form.title), { target: { value: 'Vuelta larga' } });
    fireEvent.change(screen.getByLabelText('Trail (minutos)'), { target: { value: '170' } });
    fireEvent.click(screen.getByRole('button', { name: es.routes.form.save }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    const [url, init] = api.mock.calls[0]!;
    expect(url).toBe(`/api/private/routes/${ROUTE_ID}`);
    expect(init).toEqual({ method: 'PATCH', json: { title: 'Vuelta larga', estimatedMinutes: { trail: 170 } } });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/es/private/routes/vuelta-al-embalse-9b2f6c1e'));
  });

  it('edit without changes does not call the API', () => {
    render(<RouteForm route={detail()} />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: es.routes.form.save }));
    expect(toasts.info).toHaveBeenCalledWith(es.routes.form.noChanges);
    expect(api).not.toHaveBeenCalled();
  });
});

// ── Detail ─────────────────────────────────────────────────────────────────────────

describe('route detail', () => {
  const images = () => ok({ items: [], max: 12, canUpload: true, remaining: 12 });

  it('shows stats, estimates, GPX download and "create a meetup" with the route', async () => {
    api.mockResolvedValue(images() as never);
    render(<ReadyRoute route={detail()} />, { wrapper });
    expect(screen.getByRole('heading', { level: 1, name: 'Vuelta al embalse' })).toBeInTheDocument();
    expect(screen.getByText('12,5 km')).toBeInTheDocument();
    expect(screen.getByText('2 h 30')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: es.routes.detail.download })).toHaveAttribute('href', '/uploads/files/routes/x/y.gpx');
    expect(screen.getByRole('link', { name: es.routes.detail.createMeetup })).toHaveAttribute('href', `/es/private/meetups/new?route=${ROUTE_ID}`);
    expect(screen.getByRole('region', { name: 'Mapa de la ruta: Vuelta al embalse' })).toBeInTheDocument();
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/api/private/routes/${ROUTE_ID}/images`));
  });

  it.each([
    ['soft', es.routes.delete.soft],
    ['hard', es.routes.delete.hard],
  ] as const)('delete answers with the %s mode', async (mode, message) => {
    api.mockImplementation(async (_path: string, init?: { method?: string }) =>
      (init?.method === 'DELETE' ? ok({ id: ROUTE_ID, mode }) : images()) as never
    );
    render(<ReadyRoute route={detail({ meetupsCount: mode === 'soft' ? 2 : 0 })} />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: es.routes.detail.delete }));
    const dialog = await screen.findByRole('alertdialog');
    if (mode === 'soft') expect(within(dialog).getByText(/Esta ruta se usa en 2 citas/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: es.routes.delete.confirm }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(message));
    expect(nav.replace).toHaveBeenCalledWith('/es/private/routes?tab=mine');
  });

  it('hides edit and delete without permissions', () => {
    api.mockResolvedValue(ok({ items: [], max: 12, canUpload: false, remaining: 0 }) as never);
    render(<ReadyRoute route={detail({ permissions: { canEdit: false, canDelete: false, canUploadImages: false } })} />, { wrapper });
    expect(screen.queryByRole('button', { name: es.routes.detail.delete })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: es.routes.detail.edit })).not.toBeInTheDocument();
  });
});

// ── Map ──────────────────────────────────────────────────────────────────────────

describe('RouteMap', () => {
  it('draws the polyline with start / finish and fits the bbox', () => {
    const r = detail({ endLatitude: 40.6, endLongitude: -3.8 });
    render(
      <LeafletRouteMap polyline={r.polyline} bbox={r.bbox} start={{ lat: 40.5, lng: -3.9 }} end={{ lat: 40.6, lng: -3.8 }} fallback={null} label="Mapa" />,
      { wrapper }
    );
    expect(leaflet.L.polyline).toHaveBeenCalledWith(r.polyline, expect.objectContaining({ className: 'stroke-primary' }));
    expect(leaflet.L.marker).toHaveBeenCalledTimes(2);
    expect(leaflet.map.fitBounds).toHaveBeenCalledWith(
      [
        [40.4, -4],
        [40.6, -3.8],
      ],
      { padding: ROUTE_FIT_PADDING, animate: false }
    );
  });

  it('a loop gets one marker; without bbox the polyline extent is used', () => {
    expect(routeBounds(null, [[1, 2], [3, -1], [2, 5]])).toEqual([
      [1, -1],
      [3, 5],
    ]);
    render(<LeafletRouteMap polyline={null} bbox={null} start={{ lat: 1, lng: 1 }} end={{ lat: 1, lng: 1 }} fallback={null} label="Mapa" />, { wrapper });
    expect(leaflet.L.marker).toHaveBeenCalledTimes(1);
    expect(leaflet.map.fitBounds).not.toHaveBeenCalled();
  });
});

// ── Groups ───────────────────────────────────────────────────────────────────────

describe('group routes', () => {
  const list = (canManage: boolean, items = [{ ...summary(), addedAt: '2026-11-02T10:00:00.000Z' }]): ApiResult<GroupRouteList> =>
    ok({ items, canManage, max: 100 });

  it('members see the routes without manage controls', async () => {
    api.mockResolvedValue(list(false) as never);
    render(<GroupRoutesSection groupId={GROUP_ID} groupSlug="trail-sierra" limit={4} />, { wrapper });
    expect(await screen.findByText('Vuelta al embalse')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: es.routes.group.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar Vuelta al embalse del grupo' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/es/private/groups/trail-sierra/routes');
  });

  it('managers add a route from the picker and remove one', async () => {
    const other = summary({ id: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9', slug: 'pico-1f2e', title: 'Subida al pico' });
    api.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (init?.method === 'POST') return ok({ groupId: GROUP_ID, routeId: other.id, attached: true }, 201) as never;
      if (init?.method === 'DELETE') return ok({ groupId: GROUP_ID, routeId: ROUTE_ID, attached: false }) as never;
      if (path.startsWith('/api/private/routes')) return page([summary(), other]) as never;
      return list(true) as never;
    });
    render(<GroupRoutesSection groupId={GROUP_ID} groupSlug="trail-sierra" />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: es.routes.group.add }));
    const dialog = await screen.findByRole('dialog');
    // Already attached → disabled.
    expect(await within(dialog).findByRole('button', { name: 'Vuelta al embalse (ya elegida)' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Elegir Subida al pico' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/api/private/groups/${GROUP_ID}/routes/${other.id}`, { method: 'POST' }));
    expect(toasts.success).toHaveBeenCalledWith(es.routes.group.added);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Subida al pico')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar Vuelta al embalse del grupo' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: es.routes.group.remove }));
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/api/private/groups/${GROUP_ID}/routes/${ROUTE_ID}`, { method: 'DELETE' }));
    await waitFor(() => expect(screen.queryByText('Vuelta al embalse')).not.toBeInTheDocument());
  });

  it('the group limit is a translated toast', async () => {
    api.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (init?.method === 'POST') return fail(409, { reason: 'group_routes_limit', max: 100 }) as never;
      if (path.startsWith('/api/private/routes')) return page([summary({ id: 'b0c1d2e3-f4a5-4b6c-8d7e-9f0a1b2c3d4e', title: 'Otra' })]) as never;
      return list(true, []) as never;
    });
    render(<GroupRoutesSection groupId={GROUP_ID} groupSlug="trail-sierra" />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: es.routes.group.add }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir Otra' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('El grupo ya tiene 100 rutas.'));
  });
});

// ── Meetups ──────────────────────────────────────────────────────────────────────

describe('meetup route', () => {
  const NOW = new Date('2026-12-01T10:00:00.000Z');

  it('the route fills empty distance, elevation and duration in the body (and sends routeId)', () => {
    const base = emptyMeetupDraft({ timeZone: 'Europe/Madrid', sport: 'trail', now: NOW });
    const body = draftToBody(withRoute(base, toDraftRoute(summary())));
    expect(body).toMatchObject({ routeId: ROUTE_ID, distanceKm: 12.5, elevationGainM: 640, estimatedMinutes: 150 });
    const typed = draftToBody({ ...withRoute(base, toDraftRoute(summary())), distanceKm: '10' });
    expect(typed.distanceKm).toBe('10');
    expect(draftToBody(base).routeId).toBeNull();
  });

  it('the picker (filtered by the meetup sport) sets the route and shows the prefill notice', async () => {
    api.mockImplementation(async () => page([summary()]) as never);
    const set = vi.fn();
    const draft = emptyMeetupDraft({ timeZone: 'Europe/Madrid', sport: 'trail', now: NOW });
    const { rerender } = render(<MeetupRouteField draft={draft} set={set} error={() => null} mode="create" idPrefix="m" />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: es.routes.meetup.choose }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir Vuelta al embalse' }));
    expect(api).toHaveBeenCalledWith('/api/private/routes?sport=trail&limit=10');
    expect(set).toHaveBeenCalledWith({ route: expect.objectContaining({ id: ROUTE_ID, distanceKm: 12.5 }) });

    rerender(<MeetupRouteField draft={{ ...draft, route: toDraftRoute(summary()) }} set={set} error={() => null} mode="create" idPrefix="m" />);
    expect(screen.getByTestId('meetup-route')).toHaveTextContent('Vuelta al embalse');
    expect(screen.getByText(es.routes.meetup.prefill)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.routes.meetup.remove }));
    expect(set).toHaveBeenLastCalledWith({ route: null });
  });

  it('?route= preselects the route (sport and town too) and creates with it', async () => {
    nav.search = `route=${ROUTE_ID}`;
    api.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (init?.method === 'POST') return ok({ id: 'meetup-1' }, 201) as never;
      if (path === `/api/private/routes/${ROUTE_ID}`) return ok(detail({ municipality: { id: '28006', name: 'Alcobendas', provinceName: 'Madrid' } })) as never;
      return page([]) as never;
    });
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    await waitFor(() => expect(api).toHaveBeenCalledWith(`/api/private/routes/${ROUTE_ID}`));
    await waitFor(() => expect(screen.getByRole('button', { name: es.meetups.wizard.next })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.change(await screen.findByLabelText(es.meetups.form.title), { target: { value: 'Trail al embalse' } });
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    expect(await screen.findByTestId('meetup-route')).toHaveTextContent('Vuelta al embalse');
    expect(screen.getByText(es.routes.meetup.prefill)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.click(await screen.findByRole('button', { name: es.meetups.wizard.create }));
    await waitFor(() => expect(api.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const [, init] = api.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(init?.json).toMatchObject({ sport: 'trail', routeId: ROUTE_ID, municipalityId: '28006', distanceKm: 12.5, elevationGainM: 640, estimatedMinutes: 150 });
  });
});

// ── Public ───────────────────────────────────────────────────────────────────────

describe('public routes', () => {
  it('lists published routes through publicApi only', async () => {
    pub.mockResolvedValue(page([summary()]) as never);
    nav.pathname = '/es/routes';
    render(<PublicRoutesView />, { wrapper });
    expect(await screen.findByText('Vuelta al embalse')).toBeInTheDocument();
    expect(pub).toHaveBeenCalledWith('/api/public/routes?limit=20');
    expect(screen.getByRole('link', { name: /Vuelta al embalse/ })).toHaveAttribute('href', '/es/routes/vuelta-al-embalse-9b2f6c1e');
    expect(api).not.toHaveBeenCalled();
  });

  it('a public route with its photos and the login CTA', async () => {
    const { createdBy: _c, groups: _g, meetupsCount: _m, permissions: _p, images: _i, ...rest } = detail();
    const data: PublicRouteDetail = { ...rest, creatorName: 'Vera', images: ['routes/x/a'] };
    pub.mockResolvedValue(ok(data) as never);
    render(<PublicRouteView slug="vuelta-al-embalse-9b2f6c1e" />, { wrapper });
    expect(await screen.findByRole('heading', { level: 1, name: 'Vuelta al embalse' })).toBeInTheDocument();
    expect(pub).toHaveBeenCalledWith('/api/public/routes/vuelta-al-embalse-9b2f6c1e');
    expect(screen.getByText('Subida por Vera')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Abrir en Rutamigo/ })).toHaveAttribute('href', '/es/private/routes/vuelta-al-embalse-9b2f6c1e');
    expect(api).not.toHaveBeenCalled();
  });

  it('404 → not available', async () => {
    pub.mockResolvedValue(fail(404) as never);
    render(<PublicRouteView slug="nope" />, { wrapper });
    expect(await screen.findByText(es.routes.notFound.title)).toBeInTheDocument();
  });

  it('the sitemap lists /routes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect((await sitemap()).some((entry) => entry.url.endsWith('/es/routes'))).toBe(true);
    vi.unstubAllGlobals();
  });
});

