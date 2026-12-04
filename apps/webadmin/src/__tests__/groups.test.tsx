import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GroupsPage from '@/app/groups/page';
import { OWNER_REQUIRED_MESSAGE } from '@/lib/groups';
import { calls, expectOnlyWebadminCalls, fail, group, member, mockFetch, ok, page, route, signIn } from './group-fixtures';

const listRoute = route('GET', /^\/api\/webadmin\/groups\?/, () => ok(page([group()])));

describe('GroupsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('lists groups and searches by name', async () => {
    const fetchMock = mockFetch(listRoute);
    render(<GroupsPage />);
    expect(await screen.findByText('trail-vigo')).toBeInTheDocument();
    expect(calls(fetchMock)[0].url).toBe('/api/webadmin/groups?limit=25&offset=0');

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: ' trail ' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'inactive' } });
    await waitFor(() =>
      expect(calls(fetchMock).map((c) => c.url)).toContain(
        '/api/webadmin/groups?limit=25&offset=0&search=trail&status=inactive'
      )
    );
  });

  it('links to the group, meetup and chat imports', async () => {
    mockFetch(listRoute);
    render(<GroupsPage />);
    expect(await screen.findByText('trail-vigo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Importar' })).toHaveAttribute('href', '/groups/import');
    expect(screen.getByRole('link', { name: 'Importar citas' })).toHaveAttribute('href', '/groups/import-meetups');
    expect(screen.getByRole('link', { name: 'Importar mensajes' })).toHaveAttribute('href', '/groups/import-messages');
  });

  it('creating a group requires an owner', async () => {
    const fetchMock = mockFetch(
      listRoute,
      route('GET', /^\/api\/webadmin\/users\?/, () => ok(page([{ userId: 'u9', name: 'Marta', email: 'marta@example.com' }]))),
      route('POST', /^\/api\/webadmin\/groups$/, () => ok(group({ id: 'g2', name: 'Corredores Lugo' }), 201))
    );
    render(<GroupsPage />);
    await screen.findByText('trail-vigo');

    fireEvent.click(screen.getByRole('button', { name: 'Nuevo grupo' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Corredores Lugo' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Running' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear grupo' }));

    expect(await screen.findByText('Elige quién será el propietario del grupo.')).toBeInTheDocument();
    expect(calls(fetchMock).some((c) => c.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('Propietario'), { target: { value: 'mar' } });
    fireEvent.click(await screen.findByRole('button', { name: /Marta/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear grupo' }));

    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'POST')).toBe(true));
    const post = calls(fetchMock).find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/webadmin/groups');
    expect(post.body).toMatchObject({
      name: 'Corredores Lugo',
      type: 'general',
      municipalityId: null,
      sports: [{ sport: 'running', levels: [], disciplines: [], isPrimary: true }],
      ownerUserId: 'u9',
    });
  });

  it('edits a group and shows the backend field error', async () => {
    const fetchMock = mockFetch(
      listRoute,
      route('PATCH', /^\/api\/webadmin\/groups\/g1$/, () => fail('Invalid group data', 400, { field: 'websiteUrl', code: 'invalid' }))
    );
    render(<GroupsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Trail Vigo' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Trail Vigo');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Debe ser una URL http:// o https://.')).toBeInTheDocument();
    const patch = calls(fetchMock).find((c) => c.method === 'PATCH')!;
    expect(patch.body).toMatchObject({ name: 'Trail Vigo', type: 'local', municipalityId: '36057' });
  });

  it('deactivates a group after confirming', async () => {
    const fetchMock = mockFetch(listRoute, route('DELETE', /groups\/g1$/, () => ok({ id: 'g1', isActive: false })));
    render(<GroupsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Desactivar' }));
    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'DELETE' && c.url === '/api/webadmin/groups/g1')).toBe(true));
  });

  it('asks for confirmation before transferring ownership', async () => {
    const fetchMock = mockFetch(
      listRoute,
      route('GET', /groups\/g1\/members\?/, () => ok(page([member({ userId: 'u1', name: 'Ana', role: 'owner' }), member()]))),
      route('PATCH', /groups\/g1\/members$/, () => ok({ groupId: 'g1', userId: 'u2', role: 'owner', changed: true })),
      route('GET', /groups\/g1$/, () => ok(group()))
    );
    render(<GroupsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Miembros de Trail Vigo' }));
    fireEvent.change(await screen.findByLabelText('Rol de Luis'), { target: { value: 'owner' } });

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Ana dejará de ser propietario');
    expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Transferir propiedad' }));
    await waitFor(() => expect(calls(fetchMock).some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls(fetchMock).find((c) => c.method === 'PATCH')!;
    expect(patch.url).toBe('/api/webadmin/groups/g1/members');
    expect(patch.body).toEqual({ userId: 'u2', role: 'owner' });
  });

  it('changes other roles directly and explains 409 owner_required', async () => {
    const fetchMock = mockFetch(
      listRoute,
      route('GET', /groups\/g1\/members\?/, () => ok(page([member({ userId: 'u1', name: 'Ana', role: 'owner' }), member()]))),
      route('PATCH', /groups\/g1\/members$/, (_url, init) =>
        JSON.parse(String(init?.body)).userId === 'u1'
          ? fail('A group needs an owner: set another owner first', 409, { reason: 'owner_required' })
          : ok({ groupId: 'g1', userId: 'u2', role: 'admin', changed: true })
      ),
      route('GET', /groups\/g1$/, () => ok(group()))
    );
    render(<GroupsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Miembros de Trail Vigo' }));

    fireEvent.change(await screen.findByLabelText('Rol de Luis'), { target: { value: 'admin' } });
    await waitFor(() => expect(calls(fetchMock).filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Rol de Ana'), { target: { value: 'member' } });
    expect(await screen.findByText(OWNER_REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(calls(fetchMock).filter((c) => c.method === 'PATCH')[1].body).toEqual({ userId: 'u1', role: 'member' });
  });
});
