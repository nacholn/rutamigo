import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import UsersPage from '@/app/users/page';
import { saveSession } from '@/lib/auth';
import { usersQuery } from '@/lib/users';

const user = (overrides: Record<string, unknown> = {}) => ({
  userId: 'u2',
  email: 'luis@example.com',
  name: 'Luis',
  municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
  sports: ['trail'],
  isAdmin: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: '2026-11-02T08:00:00.000Z',
  ...overrides,
});

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });

describe('usersQuery', () => {
  it('only sends the filters that are set', () => {
    expect(usersQuery({ search: '  ', status: 'all', offset: 0 })).toBe('limit=25&offset=0');
    expect(usersQuery({ search: 'ana ', status: 'blocked', offset: 25 })).toBe(
      'limit=25&offset=25&search=ana&status=blocked'
    );
  });
});

describe('UsersPage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    saveSession({
      access_token: 'a',
      refresh_token: 'r',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'me', email: 'admin@rutamigo.com' },
    });
  });

  it('lists users and blocks one after confirming', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(ok({ items: [user(), user({ userId: 'me', name: 'Yo', isAdmin: true })], total: 2, limit: 25, offset: 0 }))
      .mockResolvedValueOnce(ok({ userId: 'u2', isActive: false }))
      .mockResolvedValue(ok({ items: [user({ isActive: false })], total: 1, limit: 25, offset: 0 }));

    render(<UsersPage />);
    expect(await screen.findByText('Luis')).toBeInTheDocument();
    // No block button on your own row.
    expect(screen.getAllByRole('button', { name: 'Bloquear' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bloquear' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe('/api/webadmin/users/u2');
    expect(init?.method).toBe('PATCH');
    expect(init?.body).toBe('{"isActive":false}');
    expect(await screen.findByText('Bloqueado')).toBeInTheDocument();
  });
});
