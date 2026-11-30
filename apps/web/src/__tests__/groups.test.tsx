import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CursorPage, GroupMember, GroupOverview, GroupRole, ShowJoinConfirmation } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, publicApi, type ApiResult } from '@/lib/api';
import {
  GROUP_FILTER_DEFAULTS,
  JOIN_CONFIRM_SKIP_KEY,
  groupErrorKey,
  groupFieldErrorKey,
  groupListParams,
  groupPrimaryAction,
  groupSearchParams,
  readGroupMembersTab,
  readGroupSort,
  readGroupsTab,
  shouldConfirmJoin,
} from '@/lib/groups';
import { readStorage, writeStorage } from '@/lib/storage';
import { useGroupMembership } from '@/hooks/useGroupMembership';
import { GroupView } from '@/app/[locale]/private/groups/[slug]/GroupView';
import { GroupMembersView } from '@/app/[locale]/private/groups/[slug]/members/GroupMembersView';
import { GroupsView } from '@/app/[locale]/private/groups/GroupsView';
import { SuggestGroupForm } from '@/app/[locale]/private/groups/suggestions/new/SuggestGroupForm';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '', pathname: '/es/private/groups', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const auth = vi.hoisted(() => ({ userId: 'viewer' }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ status: 'ready', user: { id: auth.userId }, profile: null }),
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown, error = 'Error'): ApiResult<never> => ({ ok: false, error, status, details });
const page = <T,>(items: T[]): ApiResult<CursorPage<T>> => ok({ items, nextCursor: null });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

const GROUP_ID = '3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const INVITATION_ID = '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a';

function member(userId: string, role: GroupRole, name: string, status: 'active' | 'pending' = 'active'): GroupMember {
  return {
    userId,
    name,
    avatarPathBase: null,
    municipality: null,
    primarySport: 'trail',
    role,
    status,
    joinedAt: '2026-10-01T10:00:00.000Z',
    requestedAt: status === 'pending' ? '2026-10-01T10:00:00.000Z' : null,
  };
}

function overview(extra: Partial<GroupOverview> = {}): GroupOverview {
  return {
    id: GROUP_ID,
    slug: 'trail-sierra-norte',
    name: 'Trail Sierra Norte',
    type: 'local',
    visibility: 'public',
    joinPolicy: 'open',
    municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' },
    sports: [{ sport: 'trail', levels: ['intermediate'], disciplines: [], isPrimary: true }],
    memberCount: 3,
    mainImagePathBase: null,
    membership: null,
    distanceKm: null,
    description: 'Salimos los sábados.',
    websiteUrl: null,
    instagramUrl: null,
    maxMeetupParticipants: 49,
    attendanceEnabled: false,
    sexes: null,
    showJoinConfirmation: 'none',
    createdAt: '2026-09-01T10:00:00.000Z',
    members: [member('owner-id', 'owner', 'Olga Owner')],
    counts: { members: 3, admins: 1, pendingRequests: null },
    pendingInvitationId: null,
    ...extra,
  };
}

/** Routes privateApi calls: `METHOD /path` exact, or a GET path prefix; anything else is an empty page. */
function routeApi(routes: Record<string, (init?: { method?: string; json?: unknown }) => ApiResult<unknown>>) {
  api.mockImplementation(async (url: string, init?: { method?: string; json?: unknown }) => {
    const method = init?.method ?? 'GET';
    const exact = routes[`${method} ${url.split('?')[0]}`];
    if (exact) return exact(init) as never;
    const prefix = method === 'GET' ? Object.keys(routes).find((k) => !k.includes(' ') && url.startsWith(k)) : undefined;
    if (prefix) return routes[prefix]!(init) as never;
    return page([]) as never;
  });
}

const writes = () => api.mock.calls.filter(([, init]) => init?.method);

beforeEach(() => {
  api.mockReset();
  Object.values(toasts).forEach((fn) => fn.mockReset());
  nav.search = '';
  nav.pathname = '/es/private/groups';
  nav.replace.mockReset();
  nav.push.mockReset();
  auth.userId = 'viewer';
  writeStorage(JOIN_CONFIRM_SKIP_KEY, null);
});

describe('group rules', () => {
  it('maps every membership state to the one primary action', () => {
    const active = (role: GroupRole) => ({ status: 'active' as const, role });
    expect(groupPrimaryAction({ membership: null, joinPolicy: 'open' })).toBe('join');
    expect(groupPrimaryAction({ membership: null, joinPolicy: 'approval' })).toBe('request');
    expect(groupPrimaryAction({ membership: { status: 'pending', role: 'member' }, joinPolicy: 'approval' })).toBe(
      'cancel_request'
    );
    expect(groupPrimaryAction({ membership: null, joinPolicy: 'approval', pendingInvitationId: INVITATION_ID })).toBe(
      'respond_invitation'
    );
    // An invitation wins over a pending request (accepting it makes you active).
    expect(
      groupPrimaryAction({
        membership: { status: 'pending', role: 'member' },
        joinPolicy: 'approval',
        pendingInvitationId: INVITATION_ID,
      })
    ).toBe('respond_invitation');
    expect(groupPrimaryAction({ membership: active('member'), joinPolicy: 'open' })).toBe('member');
    expect(groupPrimaryAction({ membership: active('owner'), joinPolicy: 'approval' })).toBe('member');
  });

  it('decides when to confirm a join', () => {
    expect(shouldConfirmJoin('always', true)).toBe(true);
    expect(shouldConfirmJoin('ask', false)).toBe(true);
    expect(shouldConfirmJoin('ask', true)).toBe(false);
    expect(shouldConfirmJoin('none', false)).toBe(false);
  });

  it('turns URL filters into API params', () => {
    const f = { ...GROUP_FILTER_DEFAULTS, q: ' sierra ', sport: 'trail', discipline: 'short', level: 'advanced' };
    expect(groupSearchParams(f)).toEqual({ q: 'sierra', sport: 'trail', discipline: 'short', level: 'advanced' });
    expect(groupSearchParams({ ...GROUP_FILTER_DEFAULTS, municipality: '28079' })).toEqual({ municipalityId: '28079' });
    expect(groupSearchParams({ ...GROUP_FILTER_DEFAULTS, municipality: '28079', area: 'near', radius: '50' })).toEqual({
      near: '28079',
      radiusKm: '50',
    });
    expect(groupSearchParams({ ...GROUP_FILTER_DEFAULTS, municipality: '28079', area: 'near', radius: '999' })).toEqual({
      near: '28079',
      radiusKm: '25',
    });
    expect(groupSearchParams({ ...GROUP_FILTER_DEFAULTS, municipality: '28079', area: 'province' })).toEqual({
      provinceCode: '28',
    });
    // Junk is dropped; a discipline needs its sport.
    expect(groupSearchParams({ ...GROUP_FILTER_DEFAULTS, sport: 'golf', discipline: 'short', level: 'pro', municipality: 'x' })).toEqual(
      {}
    );
  });

  it('reads tabs and translates error codes', () => {
    expect(readGroupsTab('discover')).toBe('discover');
    expect(readGroupsTab('nope')).toBe('mine');
    expect(readGroupMembersTab('requests', true)).toBe('requests');
    expect(readGroupMembersTab('requests', false)).toBe('active');
    expect(groupErrorKey(fail(409, { reason: 'owner_must_transfer' }))).toBe('ownerMustTransfer');
    expect(groupErrorKey(fail(409, { reason: 'owner_cannot_leave' }))).toBe('ownerCannotLeave');
    expect(groupErrorKey(fail(429, { reason: 'too_many_pending_suggestions', max: 3 }))).toBe('tooManySuggestions');
    expect(groupErrorKey(fail(404))).toBe('groupNotFound');
    expect(groupErrorKey(fail(0, undefined, 'network'))).toBe('network');
    expect(groupFieldErrorKey({ field: 'name', code: 'too_short' })).toBe('name_too_short');
    expect(groupFieldErrorKey({ field: 'visibility', code: 'invalid' })).toBe('generic');
  });

  it('storage never throws', () => {
    expect(writeStorage('x', '1')).toBe(true);
    expect(readStorage('x')).toBe('1');
    const spy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readStorage('x')).toBeNull();
    spy.mockRestore();
    writeStorage('x', null);
  });
});

describe('useGroupMembership', () => {
  it('calls the right endpoint and method for every action', async () => {
    api.mockResolvedValue(ok({ groupId: GROUP_ID, membership: { status: 'active', role: 'member' } }));
    const { result } = renderHook(() => useGroupMembership(GROUP_ID), { wrapper });
    const members = `/api/private/groups/${GROUP_ID}/members`;
    const invitation = `/api/private/group-invitations/${INVITATION_ID}`;
    const expectations: [() => Promise<unknown>, string, string, unknown][] = [
      [() => result.current.join(), members, 'POST', undefined],
      [() => result.current.leave(), members, 'DELETE', undefined],
      [() => result.current.cancelRequest(), members, 'DELETE', undefined],
      [() => result.current.acceptInvitation(INVITATION_ID), invitation, 'PATCH', { action: 'accept' }],
      [() => result.current.declineInvitation(INVITATION_ID), invitation, 'PATCH', { action: 'decline' }],
    ];
    for (const [run, url, method, json] of expectations) {
      api.mockClear();
      await act(async () => {
        await run();
      });
      expect(api).toHaveBeenCalledTimes(1);
      expect(api.mock.calls[0]?.[0]).toBe(url);
      expect(api.mock.calls[0]?.[1]?.method).toBe(method);
      expect(api.mock.calls[0]?.[1]?.json).toEqual(json);
    }
  });

  it('toasts "requested" for approval groups and translated errors (never silent)', async () => {
    const { result } = renderHook(() => useGroupMembership(GROUP_ID), { wrapper });
    api.mockResolvedValueOnce(ok({ groupId: GROUP_ID, membership: { status: 'pending', role: 'member' } }, 201));
    await act(async () => {
      await result.current.join();
    });
    expect(toasts.success).toHaveBeenCalledWith(es.groups.toast.requested);

    api.mockResolvedValueOnce(fail(409, { reason: 'owner_must_transfer' }));
    await act(async () => {
      await result.current.leave();
    });
    expect(toasts.error).toHaveBeenCalledWith(es.groups.errors.ownerMustTransfer);
  });
});

describe('group page', () => {
  const renderGroup = (o: GroupOverview | ApiResult<unknown>) => {
    routeApi({
      '/api/private/groups/trail-sierra-norte/overview': () => ('ok' in o ? o : ok(o)),
      [`POST /api/private/groups/${GROUP_ID}/members`]: () =>
        ok({ groupId: GROUP_ID, membership: { status: 'active', role: 'member' } }, 201),
    });
    return render(<GroupView slug="trail-sierra-norte" />, { wrapper });
  };

  it('shows the not-found state on 404', async () => {
    renderGroup(fail(404, { reason: 'group_not_found' }));
    expect(await screen.findByText(es.groups.notFound.title)).toBeInTheDocument();
  });

  it('offers Join on open groups and joins directly with show_join_confirmation none', async () => {
    renderGroup(overview());
    fireEvent.click(await screen.findByRole('button', { name: es.groups.actions.join }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.[0]).toBe(`/api/private/groups/${GROUP_ID}/members`);
    expect(writes()[0]?.[1]?.method).toBe('POST');
  });

  it('offers Request to join on approval groups', async () => {
    renderGroup(overview({ joinPolicy: 'approval' }));
    expect(await screen.findByRole('button', { name: es.groups.actions.request })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: es.groups.actions.join })).not.toBeInTheDocument();
  });

  it('offers Cancel request while pending', async () => {
    renderGroup(overview({ joinPolicy: 'approval', membership: { status: 'pending', role: 'member' } }));
    fireEvent.click(await screen.findByRole('button', { name: es.groups.actions.cancelRequest }));
    await waitFor(() => expect(writes()[0]?.[1]?.method).toBe('DELETE'));
  });

  it('offers Accept / Decline with a pending invitation', async () => {
    renderGroup(overview({ visibility: 'private', pendingInvitationId: INVITATION_ID }));
    expect(await screen.findByRole('button', { name: es.groups.actions.acceptInvitation })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.groups.actions.declineInvitation }));
    await waitFor(() => expect(writes()[0]?.[0]).toBe(`/api/private/group-invitations/${INVITATION_ID}`));
    expect(writes()[0]?.[1]?.json).toEqual({ action: 'decline' });
  });

  it('gives members Chat and Create meetup, and only managers Manage', async () => {
    const { unmount } = renderGroup(overview({ membership: { status: 'active', role: 'member' } }));
    const chat = await screen.findByRole('link', { name: es.groups.actions.chat });
    expect(chat).toHaveAttribute('href', `/es/private/chat?group=${GROUP_ID}`);
    // The subfooter's link and the empty "Next meetup" CTA both point to the wizard with the slug.
    for (const link of screen.getAllByRole('link', { name: es.groups.actions.createMeetup })) {
      expect(link).toHaveAttribute('href', '/es/private/meetups/new?group=trail-sierra-norte');
    }
    expect(screen.queryByRole('link', { name: es.groups.manage })).not.toBeInTheDocument();
    unmount();

    renderGroup(overview({ membership: { status: 'active', role: 'owner' } }));
    expect((await screen.findAllByRole('link', { name: es.groups.manage })).length).toBeGreaterThan(0);
  });

  it('Chat goes straight to the conversation with conversationId, else ChatResolver or nothing', async () => {
    const member = { status: 'active', role: 'member' } as const;
    const first = renderGroup(overview({ membership: member, conversationId: 'conv-1' }));
    expect(await screen.findByRole('link', { name: es.groups.actions.chat })).toHaveAttribute('href', '/es/private/chat/conv-1');
    first.unmount();

    // null for a member (not in the conversation yet): the resolver explains why.
    const second = renderGroup(overview({ membership: member, conversationId: null }));
    expect(await screen.findByRole('link', { name: es.groups.actions.chat })).toHaveAttribute('href', `/es/private/chat?group=${GROUP_ID}`);
    second.unmount();

    // Not a member: no Chat at all.
    renderGroup(overview({ conversationId: null }));
    expect(await screen.findByRole('button', { name: es.groups.actions.join })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: es.groups.actions.chat })).not.toBeInTheDocument();
  });

  it('explains why the owner cannot leave', async () => {
    routeApi({
      '/api/private/groups/trail-sierra-norte/overview': () => ok(overview({ membership: { status: 'active', role: 'owner' } })),
      [`DELETE /api/private/groups/${GROUP_ID}/members`]: () => fail(409, { reason: 'owner_must_transfer' }),
    });
    render(<GroupView slug="trail-sierra-norte" />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: es.groups.leave.button }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: es.groups.leave.confirm }));
    expect(await screen.findByRole('alert')).toHaveTextContent(es.groups.errors.ownerMustTransfer);
  });

  it('sends ?tab=requests on to the members page', async () => {
    nav.search = 'tab=requests';
    renderGroup(overview());
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/es/private/groups/trail-sierra-norte/members?tab=requests'));
  });
});

describe('join confirmation', () => {
  const renderWith = (setting: ShowJoinConfirmation) => {
    routeApi({
      '/api/private/groups/trail-sierra-norte/overview': () => ok(overview({ showJoinConfirmation: setting })),
      [`POST /api/private/groups/${GROUP_ID}/members`]: () =>
        ok({ groupId: GROUP_ID, membership: { status: 'active', role: 'member' } }, 201),
    });
    return render(<GroupView slug="trail-sierra-norte" />, { wrapper });
  };

  it('always: asks every time, even after "don\'t ask again"', async () => {
    writeStorage(JOIN_CONFIRM_SKIP_KEY, '1');
    renderWith('always');
    fireEvent.click(await screen.findByRole('button', { name: es.groups.actions.join }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: es.groups.joinDialog.confirm }));
    await waitFor(() => expect(writes()).toHaveLength(1));
  });

  it('ask: offers "don\'t ask again" and remembers it', async () => {
    const { unmount } = renderWith('ask');
    fireEvent.click(await screen.findByRole('button', { name: es.groups.actions.join }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: es.groups.joinDialog.dontAskAgain }));
    fireEvent.click(within(dialog).getByRole('button', { name: es.groups.joinDialog.confirm }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(readStorage(JOIN_CONFIRM_SKIP_KEY)).toBe('1');
    unmount();

    api.mockClear();
    renderWith('ask');
    fireEvent.click(await screen.findByRole('button', { name: es.groups.actions.join }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

describe('members page', () => {
  const OWNER = member('owner-id', 'owner', 'Olga Owner');
  const ADMIN = member('admin-id', 'admin', 'Alba Admin');
  const MEMBER = member('member-id', 'member', 'Marta Member');

  const renderMembers = (viewer: GroupMember) => {
    auth.userId = viewer.userId;
    nav.pathname = '/es/private/groups/trail-sierra-norte/members';
    routeApi({
      '/api/private/groups/trail-sierra-norte/overview': () =>
        ok(overview({ membership: { status: 'active', role: viewer.role }, counts: { members: 3, admins: 1, pendingRequests: 0 } })),
      [`/api/private/groups/${GROUP_ID}/members`]: () => page([OWNER, ADMIN, MEMBER]),
    });
    return render(<GroupMembersView slug="trail-sierra-norte" />, { wrapper });
  };

  const t = es.groups.members;
  const rowButtons = (name: string) => ({
    promote: screen.queryByRole('button', { name: t.promoteNamed.replace('{name}', name) }),
    demote: screen.queryByRole('button', { name: t.demoteNamed.replace('{name}', name) }),
    transfer: screen.queryByRole('button', { name: t.transferNamed.replace('{name}', name) }),
    remove: screen.queryByRole('button', { name: t.removeNamed.replace('{name}', name) }),
  });

  it('owner: promote / transfer / remove members, demote admins, nothing on self', async () => {
    renderMembers(OWNER);
    await screen.findByText('Marta Member');
    const m = rowButtons('Marta Member');
    expect(m.promote).toBeInTheDocument();
    expect(m.transfer).toBeInTheDocument();
    expect(m.remove).toBeInTheDocument();
    expect(m.demote).not.toBeInTheDocument();
    const a = rowButtons('Alba Admin');
    expect(a.demote).toBeInTheDocument();
    expect(a.promote).not.toBeInTheDocument();
    expect(a.remove).toBeInTheDocument();
    expect(Object.values(rowButtons('Olga Owner')).every((b) => b === null)).toBe(true);
    // Managers see the Requests and Invite tabs.
    expect(screen.getByRole('link', { name: t.tabs.requests })).toBeInTheDocument();
  });

  it('admin: only removes plain members', async () => {
    renderMembers(ADMIN);
    await screen.findByText('Marta Member');
    const m = rowButtons('Marta Member');
    expect(m.remove).toBeInTheDocument();
    expect(m.promote).not.toBeInTheDocument();
    expect(m.transfer).not.toBeInTheDocument();
    expect(Object.values(rowButtons('Olga Owner')).every((b) => b === null)).toBe(true);
    expect(Object.values(rowButtons('Alba Admin')).every((b) => b === null)).toBe(true);
  });

  it('member: no actions and no manager tabs', async () => {
    renderMembers(MEMBER);
    await screen.findByText('Olga Owner');
    for (const name of ['Olga Owner', 'Alba Admin']) {
      expect(Object.values(rowButtons(name)).every((b) => b === null)).toBe(true);
    }
    expect(screen.queryByRole('link', { name: t.tabs.requests })).not.toBeInTheDocument();
  });

  it('transfers ownership only after confirming', async () => {
    renderMembers(OWNER);
    await screen.findByText('Marta Member');
    fireEvent.click(rowButtons('Marta Member').transfer!);
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: t.confirmTransfer.confirm }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.[0]).toBe(`/api/private/groups/${GROUP_ID}/members/member-id`);
    expect(writes()[0]?.[1]).toMatchObject({ method: 'PATCH', json: { action: 'transfer_ownership' } });
  });

  it('approves pending requests in the Requests tab', async () => {
    nav.search = 'tab=requests';
    auth.userId = 'admin-id';
    nav.pathname = '/es/private/groups/trail-sierra-norte/members';
    const PENDING = member('new-id', 'member', 'Nico Nuevo', 'pending');
    routeApi({
      '/api/private/groups/trail-sierra-norte/overview': () =>
        ok(overview({ membership: { status: 'active', role: 'admin' }, counts: { members: 3, admins: 1, pendingRequests: 1 } })),
      [`/api/private/groups/${GROUP_ID}/members`]: () => page([PENDING]),
      [`PATCH /api/private/groups/${GROUP_ID}/members/new-id`]: () =>
        ok({ groupId: GROUP_ID, member: { userId: 'new-id', role: 'member', status: 'active' }, changed: true }),
    });
    render(<GroupMembersView slug="trail-sierra-norte" />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: t.approveNamed.replace('{name}', 'Nico Nuevo') }));
    await waitFor(() => expect(screen.queryByText('Nico Nuevo')).not.toBeInTheDocument());
    expect(writes()[0]?.[1]).toMatchObject({ method: 'PATCH', json: { action: 'approve' } });
    expect(api.mock.calls.some(([url]) => url.includes('status=pending'))).toBe(true);
  });
});

describe('groups list', () => {
  it('My groups loads mine=true and received invitations', async () => {
    api.mockResolvedValue(page([]));
    render(<GroupsView />, { wrapper });
    await screen.findByText(es.groups.mine.empty.title);
    const urls = api.mock.calls.map(([url]) => url);
    expect(urls).toContain('/api/private/groups?mine=true&limit=20');
    expect(urls).toContain('/api/private/group-invitations?limit=20');
  });

  it('Discover reads its filters from the URL', async () => {
    nav.search = 'tab=discover&sport=trail&level=beginner&municipality=28079&area=near&radius=50';
    api.mockResolvedValue(page([]));
    vi.mocked(publicApi).mockResolvedValue(
      ok([{ id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 }])
    );
    render(<GroupsView />, { wrapper });
    await screen.findByText(es.groups.discover.noResults.title);
    expect(api.mock.calls.map(([url]) => url)).toContain(
      '/api/private/groups?sport=trail&level=beginner&near=28079&radiusKm=50&limit=20'
    );
    expect(screen.getByRole('link', { name: es.groups.tabs.discover })).toHaveAttribute('aria-current', 'page');
    // The town chip names the area.
    expect(await screen.findByRole('button', { name: /A 50 km de Madrid/ })).toBeInTheDocument();
  });

  it('Discover sorts by most members from the URL and the toggle writes ?sort=', async () => {
    nav.search = 'tab=discover&sport=trail&sort=members';
    nav.replace.mockClear();
    api.mockResolvedValue(page([]));
    render(<GroupsView />, { wrapper });
    await screen.findByText(es.groups.discover.noResults.title);
    expect(api.mock.calls.map(([url]) => url)).toContain('/api/private/groups?sport=trail&sort=members&limit=20');
    const sort = screen.getByRole('group', { name: es.groups.discover.sort.label });
    expect(within(sort).getByRole('button', { name: es.groups.discover.sort.members })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(sort).getByRole('button', { name: es.groups.discover.sort.name }));
    expect(nav.replace).toHaveBeenCalledWith('/es/private/groups?tab=discover&sport=trail', { scroll: false });
  });

  it('Discover by name leaves sort out; Most members adds it', async () => {
    nav.search = 'tab=discover';
    nav.replace.mockClear();
    api.mockResolvedValue(page([]));
    render(<GroupsView />, { wrapper });
    await screen.findByText(es.groups.discover.empty.title);
    expect(api.mock.calls.map(([url]) => url)).toContain('/api/private/groups?limit=20');
    expect(screen.getByRole('button', { name: es.groups.discover.sort.name })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: es.groups.discover.sort.members }));
    expect(nav.replace).toHaveBeenCalledWith('/es/private/groups?tab=discover&sort=members', { scroll: false });
    expect(groupListParams({ ...GROUP_FILTER_DEFAULTS, q: 'x' }, 'members')).toEqual({ q: 'x', sort: 'members' });
    expect(groupListParams(GROUP_FILTER_DEFAULTS, 'name')).toEqual({});
    expect(readGroupSort('members')).toBe('members');
    expect(readGroupSort('popular')).toBe('name');
  });
});

describe('suggest a group', () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('validates on submit before calling the API', async () => {
    render(<SuggestGroupForm />, { wrapper });
    const submit = screen.getByRole('button', { name: es.groups.suggest.submit });

    fireEvent.click(submit);
    expect(await screen.findByText(es.groups.suggest.fieldErrors.name_required)).toBeInTheDocument();

    fill(es.groups.suggest.name, 'Tr');
    fireEvent.click(submit);
    expect(await screen.findByText(es.groups.suggest.fieldErrors.name_too_short)).toBeInTheDocument();

    fill(es.groups.suggest.name, 'Trail Sierra Norte');
    fireEvent.click(submit);
    expect(await screen.findByText(es.groups.suggest.fieldErrors.sports_required)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: es.sports.trail.name }));
    fill(es.groups.suggest.type, 'local');
    fireEvent.click(submit);
    expect(await screen.findByText(es.groups.suggest.fieldErrors.municipalityId_required)).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });

  it('sends a valid suggestion and shows the 429 limit as a translated message', async () => {
    api.mockResolvedValueOnce(fail(429, { reason: 'too_many_pending_suggestions', max: 3 }));
    render(<SuggestGroupForm />, { wrapper });
    fill(es.groups.suggest.name, '  Trail   Sierra Norte ');
    fireEvent.click(screen.getByRole('checkbox', { name: es.sports.trail.name }));
    fireEvent.click(screen.getByRole('button', { name: es.groups.suggest.submit }));

    expect(await screen.findByRole('alert')).toHaveTextContent(es.groups.errors.tooManySuggestions.replace('{max}', '3'));
    expect(api).toHaveBeenCalledWith('/api/private/group-suggestions', {
      method: 'POST',
      json: { name: 'Trail Sierra Norte', description: null, sports: ['trail'], type: 'general', municipalityId: null },
    });
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('goes to my suggestions after sending', async () => {
    api.mockResolvedValueOnce(ok({ id: 's1' }, 201));
    render(<SuggestGroupForm />, { wrapper });
    fill(es.groups.suggest.name, 'Trail Sierra Norte');
    fireEvent.click(screen.getByRole('checkbox', { name: es.sports.trail.name }));
    fireEvent.click(screen.getByRole('button', { name: es.groups.suggest.submit }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/es/private/groups/suggestions'));
    expect(toasts.success).toHaveBeenCalledWith(es.groups.suggest.sent);
  });
});
