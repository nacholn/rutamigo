import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GroupSuggestionsPage from '@/app/group-suggestions/page';
import { calls, expectOnlyWebadminCalls, fail, mockFetch, ok, page, route, signIn, suggestion } from './group-fixtures';

const approved = {
  suggestion: suggestion({ status: 'approved', createdGroup: { id: 'g1', slug: 'trail-vigo' } }),
  group: { id: 'g1', slug: 'trail-vigo', name: 'Trail Vigo' },
};

describe('GroupSuggestionsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('lists pending suggestions by default and approves with the edited form', async () => {
    const fetchMock = mockFetch(
      route('GET', /^\/api\/webadmin\/group-suggestions\?/, () => ok(page([suggestion()]))),
      route('PATCH', /^\/api\/webadmin\/group-suggestions\/s1$/, () => ok(approved))
    );

    render(<GroupSuggestionsPage />);
    expect(await screen.findByText('ana@example.com')).toBeInTheDocument();
    expect(calls(fetchMock)[0].url).toBe('/api/webadmin/group-suggestions?status=pending&limit=25&offset=0');

    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    const name = screen.getByLabelText('Nombre');
    expect(name).toHaveValue('Trail Vigo');
    fireEvent.change(name, { target: { value: '  Trail  Vigo Norte ' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Trail: Avanzado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y crear grupo' }));

    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls(fetchMock).find((c) => c.method === 'PATCH')!;
    expect(patch.url).toBe('/api/webadmin/group-suggestions/s1');
    // Default owner = the suggester: no ownerUserId is sent.
    expect(patch.body).toEqual({
      action: 'approve',
      group: {
        name: 'Trail Vigo Norte',
        description: 'Salidas los sábados',
        type: 'local',
        municipalityId: '36057',
        sports: [
          { sport: 'running', levels: [], disciplines: [], isPrimary: false },
          { sport: 'trail', levels: ['advanced'], disciplines: [], isPrimary: true },
        ],
        visibility: 'public',
        joinPolicy: 'open',
        maxMeetupParticipants: 49,
        attendanceEnabled: true,
        websiteUrl: null,
        instagramUrl: null,
        metaDescription: null,
        showJoinConfirmation: 'ask',
      },
    });

    // The created group is linked.
    const status = await screen.findByRole('status');
    expect(within(status).getByRole('link', { name: 'Trail Vigo' })).toHaveAttribute('href', '/groups?id=g1');
    expect(status).toHaveTextContent('/private/groups/trail-vigo');
  });

  it('approves with another owner picked from the user search', async () => {
    const fetchMock = mockFetch(
      route('GET', /^\/api\/webadmin\/group-suggestions\?/, () => ok(page([suggestion()]))),
      route('GET', /^\/api\/webadmin\/users\?/, () =>
        ok(page([{ userId: 'u9', name: 'Marta', email: 'marta@example.com' }]))
      ),
      route('PATCH', /group-suggestions\/s1$/, () => ok(approved))
    );

    render(<GroupSuggestionsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Otra persona' }));

    // Owner required when "another person" is chosen.
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y crear grupo' }));
    expect(await screen.findByText('Elige quién será el propietario.')).toBeInTheDocument();
    expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(false);

    fireEvent.change(screen.getByLabelText('Buscar propietario'), { target: { value: 'mar' } });
    fireEvent.click(await screen.findByRole('button', { name: /Marta/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y crear grupo' }));

    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls(fetchMock).find((c) => c.method === 'PATCH')!;
    expect(patch.body).toMatchObject({ action: 'approve', ownerUserId: 'u9' });
    const usersCall = calls(fetchMock).find((c) => c.url.startsWith('/api/webadmin/users'))!;
    expect(usersCall.url).toContain('search=mar');
  });

  it('validates client-side and shows the backend field error under its field', async () => {
    const fetchMock = mockFetch(
      route('GET', /^\/api\/webadmin\/group-suggestions\?/, () => ok(page([suggestion()]))),
      route('PATCH', /group-suggestions\/s1$/, () =>
        fail('Invalid group data', 400, { field: 'municipalityId', code: 'invalid' })
      )
    );

    render(<GroupSuggestionsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y crear grupo' }));
    expect(await screen.findByText(/Demasiado corto/)).toBeInTheDocument();
    expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(false);

    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Trail Vigo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y crear grupo' }));
    expect(await screen.findByText('Ese municipio no existe.')).toBeInTheDocument();
  });

  it('rejects with a note', async () => {
    const fetchMock = mockFetch(
      route('GET', /^\/api\/webadmin\/group-suggestions\?/, () => ok(page([suggestion()]))),
      route('PATCH', /group-suggestions\/s1$/, () =>
        ok({ suggestion: suggestion({ status: 'rejected', adminNote: 'Ya existe uno igual' }) })
      )
    );

    render(<GroupSuggestionsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rechazar' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'), { target: { value: ' Ya existe uno igual ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));

    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls(fetchMock).find((c) => c.method === 'PATCH')!;
    expect(patch.url).toBe('/api/webadmin/group-suggestions/s1');
    expect(patch.body).toEqual({ action: 'reject', note: 'Ya existe uno igual' });
    expect(await screen.findByText('Ya existe uno igual')).toBeInTheDocument();
  });

  it('filters by status', async () => {
    const fetchMock = mockFetch(route('GET', /group-suggestions\?/, () => ok(page([]))));
    render(<GroupSuggestionsPage />);
    expect(await screen.findByText('No hay sugerencias.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
    await waitFor(() =>
      expect(calls(fetchMock).map((c) => c.url)).toContain('/api/webadmin/group-suggestions?status=all&limit=25&offset=0')
    );
  });
});
