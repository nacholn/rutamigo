import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendRequestItem, Relationship, UserOverview } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import {
  primaryRelationshipAction,
  readContactsTab,
  readRequestsDirection,
  secondaryRelationshipActions,
  socialErrorKey,
  sportMetric,
} from '@/lib/social';
import { useRelationshipActions } from '@/hooks/useRelationshipActions';
import { ShellBadgesProvider } from '@/contexts/ShellBadgesContext';
import { PRIVATE_NAV, isNavActive } from '@/components/layout/private-nav';
import { ContactsView } from '@/app/[locale]/private/contacts/ContactsView';
import { UserProfileView } from '@/app/[locale]/private/users/[userId]/UserProfileView';
import { PEOPLE_FILTER_DEFAULTS, peopleSearchParams } from '@/app/[locale]/private/people/PeopleView';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private/contacts',
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown, error = 'Error'): ApiResult<never> => ({ ok: false, error, status, details });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

const USER_ID = '0b9f5c8e-7a52-4c1e-9d3a-2f6b1a4c8e11';
const REQUEST_ID = '6f1d2c3b-4a59-4e7f-8a1b-9c0d1e2f3a4b';

const summary = { userId: USER_ID, name: 'Ana García', avatarPathBase: null, municipality: null, primarySport: 'trail' as const };

function overview(relationship: Relationship, extra: Partial<UserOverview> = {}): UserOverview {
  return {
    ...summary,
    municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' },
    bio: 'Me encanta el monte.',
    sports: [{ sport: 'trail', level: 'intermediate', disciplines: ['short'], paceSecPerKm: 390, isPrimary: true }],
    counts: { friends: 3 },
    memberSince: '2026-05-01T10:00:00.000Z',
    relationship,
    requestId: relationship.startsWith('pending') ? REQUEST_ID : null,
    restricted: false,
    activity: { upcoming: [], recent: [] },
    ...extra,
  };
}

beforeEach(() => {
  api.mockReset();
  Object.values(toasts).forEach((fn) => fn.mockReset());
  nav.search = '';
});

describe('relationship action mapping', () => {
  it('maps every relationship to the one primary action', () => {
    const expected: Record<Relationship, ReturnType<typeof primaryRelationshipAction>> = {
      self: 'edit',
      none: 'add',
      pending_outgoing: 'cancel',
      pending_incoming: 'respond',
      friends: 'message',
      blocked_by_me: 'unblock',
      blocked_me: null,
    };
    for (const [relationship, action] of Object.entries(expected)) {
      expect(primaryRelationshipAction(relationship as Relationship), relationship).toBe(action);
    }
  });

  it('offers remove only to friends and block to everyone else but self and blocked', () => {
    expect(secondaryRelationshipActions('friends')).toEqual(['remove', 'block']);
    expect(secondaryRelationshipActions('none')).toEqual(['block']);
    expect(secondaryRelationshipActions('pending_incoming')).toEqual(['block']);
    expect(secondaryRelationshipActions('self')).toEqual([]);
    expect(secondaryRelationshipActions('blocked_by_me')).toEqual([]);
  });

  it('maps backend error reasons to translation keys', () => {
    expect(socialErrorKey(fail(429, { reason: 'friend_request_cooldown' }))).toBe('cooldown');
    expect(socialErrorKey(fail(409, { reason: 'already_friends' }))).toBe('alreadyFriends');
    expect(socialErrorKey(fail(409, { reason: 'not_pending' }))).toBe('notPending');
    expect(socialErrorKey(fail(404))).toBe('notAvailable');
    expect(socialErrorKey(fail(0, undefined, 'network'))).toBe('network');
    expect(socialErrorKey(fail(500))).toBe('generic');
  });

  it('reads the sport metric, tabs and directions', () => {
    expect(sportMetric('trail', 330)).toEqual({ kind: 'pace', value: '5:30' });
    expect(sportMetric('cycling', 144)).toEqual({ kind: 'speed', value: '25' });
    expect(sportMetric('trekking', 600)).toBeNull();
    expect(sportMetric('running', null)).toBeNull();
    expect(readContactsTab('requests')).toBe('requests');
    expect(readContactsTab('nope')).toBe('friends');
    expect(readRequestsDirection('sent')).toBe('sent');
    expect(readRequestsDirection(null)).toBe('received');
  });

  it('turns people filters into API params', () => {
    expect(peopleSearchParams({ ...PEOPLE_FILTER_DEFAULTS, q: ' ana ', sport: 'trail', municipality: '28079' })).toEqual({
      q: 'ana',
      sport: 'trail',
      municipalityId: '28079',
    });
    expect(peopleSearchParams({ ...PEOPLE_FILTER_DEFAULTS, sport: 'golf' }).sport).toBe('');
  });
});

describe('useRelationshipActions', () => {
  it('calls the right endpoint and method for every action', async () => {
    api.mockResolvedValue(ok({ id: REQUEST_ID, status: 'pending' }));
    const { result } = renderHook(() => useRelationshipActions(USER_ID), { wrapper });

    const expectations: [() => Promise<unknown>, string, string, unknown][] = [
      [() => result.current.send(), '/api/private/friend-requests', 'POST', { userId: USER_ID }],
      [() => result.current.cancel(REQUEST_ID), `/api/private/friend-requests/${REQUEST_ID}`, 'DELETE', undefined],
      [() => result.current.accept(REQUEST_ID), `/api/private/friend-requests/${REQUEST_ID}`, 'PATCH', { action: 'accept' }],
      [() => result.current.reject(REQUEST_ID), `/api/private/friend-requests/${REQUEST_ID}`, 'PATCH', { action: 'reject' }],
      [() => result.current.remove(), `/api/private/friends/${USER_ID}`, 'DELETE', undefined],
      [() => result.current.block(), '/api/private/blocks', 'POST', { userId: USER_ID }],
      // Path param, not the query string Bicicita used.
      [() => result.current.unblock(), `/api/private/blocks/${USER_ID}`, 'DELETE', undefined],
    ];

    for (const [run, url, method, json] of expectations) {
      api.mockClear();
      await act(async () => {
        await run();
      });
      const writes = api.mock.calls.filter(([, init]) => init?.method);
      expect(writes).toHaveLength(1);
      expect(writes[0]?.[0]).toBe(url);
      expect(writes[0]?.[1]?.method).toBe(method);
      expect(writes[0]?.[1]?.json).toEqual(json);
    }
  });

  it('refreshes the friend-request count after accepting', async () => {
    api.mockImplementation(async (url) =>
      String(url).endsWith('/count') ? ok({ received: 0 }) : ok({ id: REQUEST_ID, status: 'accepted', respondedAt: null })
    );
    const { result } = renderHook(() => useRelationshipActions(USER_ID), { wrapper });
    await act(async () => {
      await result.current.accept(REQUEST_ID);
    });
    expect(api.mock.calls.map(([url]) => url)).toContain('/api/private/friend-requests/count');
    expect(toasts.success).toHaveBeenCalledWith('¡Ya sois amigos!');
  });

  it('shows the translated message of the backend error code', async () => {
    const { result } = renderHook(() => useRelationshipActions(USER_ID), { wrapper });

    api.mockResolvedValueOnce(fail(409, { reason: 'already_friends' }));
    await act(async () => {
      await result.current.send();
    });
    expect(toasts.error).toHaveBeenLastCalledWith('Ya sois amigos.');

    api.mockResolvedValueOnce(fail(429, { reason: 'friend_request_cooldown', retryAfter: '2026-12-20T10:00:00.000Z' }));
    await act(async () => {
      await result.current.send();
    });
    expect(toasts.error).toHaveBeenLastCalledWith(
      'Rechazó tu solicitud hace poco. Podrás volver a pedírselo a partir del 20 de diciembre de 2026.'
    );

    api.mockResolvedValueOnce(fail(0, undefined, 'network'));
    await act(async () => {
      await result.current.block();
    });
    expect(toasts.error).toHaveBeenLastCalledWith('Sin conexión. Inténtalo de nuevo en un momento.');
  });
});

const requestItem = (direction: 'received' | 'sent'): FriendRequestItem => ({
  id: REQUEST_ID,
  status: 'pending',
  direction,
  createdAt: '2026-11-20T10:00:00.000Z',
  respondedAt: null,
  user: summary,
});

function renderContacts(initialBadge = 0) {
  return render(
    <ShellBadgesProvider initial={{ friendRequests: initialBadge }}>
      <ContactsView />
    </ShellBadgesProvider>,
    { wrapper }
  );
}

describe('Contacts', () => {
  const tabs = () => within(screen.getByRole('navigation', { name: 'Secciones de contactos' }));

  it.each([
    ['', 'Amigos', '/api/private/friends?limit=20'],
    ['tab=requests', 'Solicitudes', '/api/private/friend-requests?direction=received&limit=20'],
    ['tab=requests&direction=sent', 'Solicitudes', '/api/private/friend-requests?direction=sent&limit=20'],
    ['tab=blocked', 'Bloqueados', '/api/private/blocks?limit=20'],
  ])('?%s marks %s as the active tab and loads its list', async (search, active, url) => {
    nav.search = search;
    api.mockResolvedValue(ok({ items: [], nextCursor: null }));
    renderContacts();
    const links = tabs().getAllByRole('link');
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual([active]);
    await waitFor(() => expect(api).toHaveBeenCalledWith(url));
  });

  it('links tabs through the URL', () => {
    api.mockResolvedValue(ok({ items: [], nextCursor: null }));
    renderContacts();
    expect(tabs().getByRole('link', { name: 'Solicitudes' })).toHaveAttribute('href', '/es/private/contacts?tab=requests');
    expect(tabs().getByRole('link', { name: 'Amigos' })).toHaveAttribute('href', '/es/private/contacts');
  });

  it('accepting a request removes it from the list and updates the badge', async () => {
    nav.search = 'tab=requests';
    api.mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.endsWith('/count')) return ok({ received: 0 });
      if (init?.method === 'PATCH') return ok({ id: REQUEST_ID, status: 'accepted', respondedAt: '2026-11-27T10:00:00.000Z' });
      return ok({ items: [requestItem('received')], nextCursor: null });
    });
    renderContacts(1);

    expect(screen.getByTestId('nav-badge')).toHaveTextContent('1');
    const accept = await screen.findByRole('button', { name: 'Aceptar la solicitud de Ana García' });
    fireEvent.click(accept);

    await waitFor(() => expect(screen.queryByText('Ana García')).not.toBeInTheDocument());
    expect(await screen.findByText('No tienes solicitudes')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('nav-badge')).not.toBeInTheDocument());
    const patch = api.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(patch?.[0]).toBe(`/api/private/friend-requests/${REQUEST_ID}`);
    expect(patch?.[1]?.json).toEqual({ action: 'accept' });
  });

  it('puts the row back when the call fails', async () => {
    nav.search = 'tab=requests&direction=sent';
    api.mockImplementation(async (_url, init) =>
      init?.method === 'DELETE' ? fail(500) : ok({ items: [requestItem('sent')], nextCursor: null })
    );
    renderContacts();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar la solicitud a Ana García' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Algo ha fallado. Inténtalo de nuevo.'));
    expect(screen.getByText('Ana García')).toBeInTheDocument();
  });
});

describe('User profile', () => {
  /** Overview from `current()`, empty stats, no medals; writes answered by `write`. */
  function route(current: () => UserOverview, write?: (url: string, init: { method?: string }) => ApiResult<unknown>) {
    api.mockImplementation(async (url, init) => {
      const path = String(url);
      if (init?.method && write) return write(path, init) as never;
      if (path.endsWith('/overview')) return ok(current()) as never;
      if (path.includes('/stats')) return ok({ restricted: false, sport: null, weeks: [], totals: null, thisWeek: null, lifetime: null, sportsPracticed: [] }) as never;
      if (path.endsWith('/count')) return ok({ received: 0 }) as never;
      return ok([]) as never;
    });
  }

  it('shows "not available" when the overview is a 404', async () => {
    api.mockResolvedValue(fail(404, { reason: 'user_not_available' }));
    render(<UserProfileView userId={USER_ID} />, { wrapper });
    expect(await screen.findByRole('heading', { name: 'Esta persona no está disponible' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buscar gente' })).toHaveAttribute('href', '/es/private/people');
    expect(api).toHaveBeenCalledWith(`/api/private/users/${USER_ID}/overview`);
  });

  it.each([
    ['none', 'Añadir amigo'],
    ['pending_outgoing', 'Cancelar solicitud'],
    ['pending_incoming', 'Aceptar'],
    ['blocked_by_me', 'Desbloquear'],
  ] as const)('relationship %s shows "%s"', async (relationship, label) => {
    route(() => overview(relationship));
    render(<UserProfileView userId={USER_ID} />, { wrapper });
    expect(await screen.findByRole('button', { name: label })).toBeInTheDocument();
  });

  it('friends get a message link and remove friend in the "⋯" menu; self gets edit + share', async () => {
    route(() => overview('friends'));
    const { unmount } = render(<UserProfileView userId={USER_ID} />, { wrapper });
    expect(await screen.findByRole('link', { name: 'Enviar mensaje' })).toHaveAttribute('href', `/es/private/chat?user=${USER_ID}`);
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    expect(await screen.findByRole('menuitem', { name: 'Eliminar de amigos' })).toBeInTheDocument();
    unmount();

    route(() => overview('self'));
    render(<UserProfileView userId={USER_ID} />, { wrapper });
    expect(await screen.findByRole('link', { name: 'Editar perfil' })).toHaveAttribute('href', '/es/private/settings/profile');
    expect(screen.getByRole('button', { name: 'Compartir perfil' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Más opciones' })).not.toBeInTheDocument();
  });

  it('sending a request turns the action into "cancel"', async () => {
    route(() => overview('none'), () => ok(requestItem('sent'), 201));
    render(<UserProfileView userId={USER_ID} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir amigo' }));
    expect(await screen.findByRole('button', { name: 'Cancelar solicitud' })).toBeInTheDocument();
    expect(toasts.success).toHaveBeenCalledWith('Solicitud enviada');
  });

  it('a request auto-accepted by the API makes you friends', async () => {
    route(() => overview('none'), () => ok({ ...requestItem('sent'), status: 'accepted' }, 201));
    render(<UserProfileView userId={USER_ID} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir amigo' }));
    expect(await screen.findByRole('link', { name: 'Enviar mensaje' })).toBeInTheDocument();
    expect(screen.getByTestId('profile-counters')).toHaveTextContent('4 amigos');
  });
});

describe('navigation', () => {
  const activeTab = (pathname: string) => PRIVATE_NAV.filter((item) => isNavActive(pathname, 'es', item)).map((i) => i.key);

  it('keeps Contacts under You and People under Explore', () => {
    expect(activeTab('/es/private/contacts')).toEqual(['me']);
    expect(activeTab('/es/private/people')).toEqual(['explore']);
    expect(activeTab('/es/private')).toEqual(['home']);
    expect(activeTab('/es/private/meetups/1')).toEqual(['explore']);
  });
});
