import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MeetupsPage from '@/app/meetups/page';
import { calls, expectOnlyWebadminCalls, fail, mockFetch, ok, page, route, signIn } from './group-fixtures';

const MEETUP_ID = '22222222-2222-4222-8222-222222222222';
const FUTURE = '2030-06-01T07:30:00.000Z'; // 09:30 in Madrid (CEST)

const adminMeetup = (overrides: Record<string, unknown> = {}) => ({
  id: MEETUP_ID,
  slug: 'rodaje-del-sabado-22222222',
  sport: 'running',
  discipline: null,
  title: 'Rodaje del sábado',
  startsAt: FUTURE,
  timezone: 'Europe/Madrid',
  municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
  group: { id: 'g1', slug: 'run-vigo', name: 'Run Vigo' },
  level: 'intermediate',
  paceMinSecPerKm: 300,
  paceMaxSecPerKm: 360,
  distanceKm: 10,
  elevationGainM: null,
  estimatedMinutes: 60,
  visibility: 'public',
  status: 'scheduled',
  counts: { signedUp: 4, guests: 1, waitlisted: 0, capacity: 10, seatsLeft: 5 },
  mainImagePathBase: null,
  distanceFromKm: null,
  organizerName: 'Ana',
  createdBy: { userId: 'u1', name: 'Ana' },
  groupInactive: false,
  createdAt: '2026-11-20T08:00:00.000Z',
  ...overrides,
});

const detail = (overrides: Record<string, unknown> = {}) => ({
  ...adminMeetup(),
  description: null,
  meetingPointName: 'Praza de España',
  meetingLatitude: null,
  meetingLongitude: null,
  route: null,
  attributes: {},
  instagramUrl: null,
  facebookUrl: null,
  stravaUrl: null,
  maxParticipants: 10,
  startedAt: null,
  finishedAt: null,
  cancelledAt: null,
  cancellationReason: null,
  updatedAt: '2026-11-21T08:00:00.000Z',
  ...overrides,
});

const listRoute = route('GET', /^\/api\/webadmin\/meetups\?/, () => ok(page([adminMeetup()])));
const detailRoute = (d = detail()) => route('GET', new RegExp(`^/api/webadmin/meetups/${MEETUP_ID}$`), () => ok(d));
const writes = (fetchMock: ReturnType<typeof mockFetch>) => calls(fetchMock).filter((c) => c.method !== 'GET');

async function openMeetup() {
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir Rodaje del sábado' }));
  return screen.findByLabelText('Título');
}

describe('MeetupsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('lists upcoming meetups and refetches with the filters', async () => {
    const fetchMock = mockFetch(listRoute);
    render(<MeetupsPage />);
    expect(await screen.findByText('Rodaje del sábado')).toBeInTheDocument();
    expect(calls(fetchMock)[0]!.url).toBe('/api/webadmin/meetups?limit=25&offset=0&when=upcoming');
    expect(screen.getByText('Run Vigo')).toBeInTheDocument();
    expect(screen.getByText('5/10')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Programada')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: ' rodaje ' } });
    fireEvent.change(screen.getByLabelText('Deporte'), { target: { value: 'trail' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'cancelled' } });
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: 'past' } });
    await waitFor(() =>
      expect(calls(fetchMock).map((c) => c.url)).toContain(
        '/api/webadmin/meetups?limit=25&offset=0&when=past&search=rodaje&sport=trail&status=cancelled'
      )
    );
  });

  it('sends only the changed fields, in the meetup zone, and shows the backend field error', async () => {
    const fetchMock = mockFetch(
      listRoute,
      detailRoute(),
      route('PATCH', /meetups\/2222/, () => fail('Invalid meetup data', 400, { field: 'maxParticipants', code: 'below_occupied', occupied: 5 }))
    );
    render(<MeetupsPage />);
    const title = await openMeetup();
    expect(screen.getByLabelText('Hora')).toHaveValue('09:30');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();

    fireEvent.change(title, { target: { value: 'Rodaje largo' } });
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText('Ritmo rápido (min/km)'), { target: { value: '4:45' } });
    fireEvent.change(screen.getByLabelText('Plazas'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Ya hay 5 plazas ocupadas.')).toBeInTheDocument();
    expect(writes(fetchMock)[0]!.body).toEqual({
      title: 'Rodaje largo',
      startsAt: '2030-06-01T08:00:00.000Z',
      paceMinSecPerKm: 285,
      paceMaxSecPerKm: 360,
      maxParticipants: 3,
    });
  });

  it('cancels with a reason after confirming', async () => {
    const fetchMock = mockFetch(
      listRoute,
      detailRoute(),
      route('POST', /meetups\/2222.*\/cancel$/, () =>
        ok(detail({ status: 'cancelled', cancelledAt: '2026-12-05T10:00:00.000Z', cancellationReason: 'Temporal' }))
      )
    );
    render(<MeetupsPage />);
    await openMeetup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar cita' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Cancelar cita' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'Temporal' } });
    fireEvent.click(confirm);

    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
    expect(writes(fetchMock)[0]).toMatchObject({ url: `/api/webadmin/meetups/${MEETUP_ID}/cancel`, body: { reason: 'Temporal' } });
    expect(await screen.findByRole('button', { name: 'Reactivar' })).toBeInTheDocument();
    expect(screen.getByText('Solo se pueden editar las citas programadas.')).toBeInTheDocument();
  });

  it('deletes after confirming and closes the panel', async () => {
    const fetchMock = mockFetch(
      listRoute,
      detailRoute(),
      route('DELETE', /meetups\/2222/, () => ok({ id: MEETUP_ID, deleted: true }))
    );
    render(<MeetupsPage />);
    await openMeetup();
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Borrar' }));
    await waitFor(() => expect(writes(fetchMock)).toEqual([{ url: `/api/webadmin/meetups/${MEETUP_ID}`, method: 'DELETE', body: undefined }]));
    await waitFor(() => expect(screen.queryByLabelText('Título')).not.toBeInTheDocument());
  });
});
