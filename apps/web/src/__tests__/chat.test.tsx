import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import {
  CHAT_UNREAD_CAP,
  REACTION_EMOJIS,
  MESSAGE_MAX_LENGTH,
  type ChatMessage,
  type ChatMessagePreview,
  type ConversationDetail,
  type ConversationSummary,
} from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import {
  applyActivity,
  canDeleteMessage,
  canEditMessage,
  compareMessageIds,
  formatUnread,
  INITIAL_MESSAGES_STATE,
  isMutedForever,
  mergeMessages,
  messagesReducer,
  MUTE_FOREVER,
  muteUntil,
  readChatTarget,
} from '@/lib/chat';
import { sendError } from '@/hooks/useChatActions';
import { TYPING_IDLE_MS, useTyping } from '@/hooks/useTyping';
import { ShellBadgesProvider, useShellBadges } from '@/contexts/ShellBadgesContext';
import { ChatView } from '@/app/[locale]/private/chat/ChatView';
import { ChatThread } from '@/components/chat/ChatThread';
import { ReadOnlyBanner } from '@/components/chat/ReadOnlyBanner';
import { ChatPanes, activeConversationId } from '@/components/chat/ChatPanes';

// ── Mocks ────────────────────────────────────────────────────────────────────────────────

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));
const api = vi.mocked(privateApi);

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private/chat',
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const ME = '11111111-1111-4111-8111-111111111111';
const ANA = '22222222-2222-4222-8222-222222222222';
const CONV = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';
const GROUP = '55555555-5555-4555-8555-555555555555';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ status: 'ready', user: { id: '11111111-1111-4111-8111-111111111111' }, profile: null }),
}));

/** A stand-in for RealtimeContext: a handler registry, a socket spy, join acks. */
const rt = vi.hoisted(() => {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const emitted: { event: string; payload: unknown }[] = [];
  return {
    handlers,
    emitted,
    joinAck: { ok: true } as { ok: boolean },
    socket: {
      emit: (event: string, payload: unknown, ack?: (result: unknown) => void) => {
        emitted.push({ event, payload });
        if (event === 'conversation:join') ack?.(rt.joinAck);
      },
    },
    fire(event: string, payload: unknown) {
      for (const handler of handlers.get(event) ?? []) handler(payload);
    },
  };
});

vi.mock('@/contexts/RealtimeContext', async () => {
  const React = await import('react');
  const { PresenceStore } = await import('@/lib/realtime');
  const on = (event: string, handler: (payload: unknown) => void) => {
    const set = rt.handlers.get(event) ?? new Set();
    set.add(handler);
    rt.handlers.set(event, set);
    return () => {
      set.delete(handler);
    };
  };
  const value = { connected: true, on, onReconnect: () => () => {}, getSocket: () => rt.socket, presence: new PresenceStore() };
  return {
    useRealtime: () => value,
    useRealtimeEvent: (event: string, handler: (payload: unknown) => void) => {
      const ref = React.useRef(handler);
      ref.current = handler;
      React.useEffect(() => on(event, (payload) => ref.current(payload)), [event]);
    },
  };
});

// ── Fixtures ─────────────────────────────────────────────────────────────────────────────

const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown, error = 'Error'): ApiResult<never> => ({ ok: false, error, status, details });

const ana = { userId: ANA, name: 'Ana García', avatarPathBase: null };
const NOW = new Date().toISOString();

function msg(id: number | string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: String(id),
    conversationId: CONV,
    kind: 'user',
    sender: ana,
    subject: null,
    body: `Hola ${id}`,
    imagePathBase: null,
    replyTo: null,
    systemCode: null,
    data: {},
    reactions: [],
    editedAt: null,
    deletedAt: null,
    createdAt: NOW,
    hidden: false,
    ...extra,
  };
}

const preview = (id: string, extra: Partial<ChatMessagePreview> = {}): ChatMessagePreview => ({
  id,
  kind: 'user',
  senderId: ANA,
  senderName: 'Ana',
  body: `Texto ${id}`,
  hasImage: false,
  systemCode: null,
  subjectName: null,
  deleted: false,
  hidden: false,
  createdAt: NOW,
  ...extra,
});

function summary(id: string, extra: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id,
    kind: 'group',
    otherUser: null,
    group: { id: GROUP, slug: 'trail-sierra', name: `Grupo ${id.slice(0, 4)}`, mainImagePathBase: null, memberCount: 12 },
    meetup: null,
    lastMessage: preview('10'),
    activityAt: NOW,
    unreadCount: 0,
    mutedUntil: null,
    isMuted: false,
    ...extra,
  };
}

function detail(extra: Partial<ConversationDetail> = {}): ConversationDetail {
  return {
    ...summary(CONV),
    group: { id: GROUP, slug: 'trail-sierra', name: 'Trail Sierra Norte', mainImagePathBase: null, memberCount: 12 },
    permissions: { canWrite: true, reason: null, canModerate: false },
    membership: { joinedAt: NOW, lastReadMessageId: null, lastReadAt: null },
    ...extra,
  };
}

type Route = (path: string, init?: RequestInit & { json?: unknown }) => ApiResult<unknown> | undefined;
let routes: Route[] = [];
const calls = () => api.mock.calls.map(([path, init]) => ({ path: path as string, method: init?.method ?? 'GET', json: init?.json }));

function BadgeProbe() {
  const { badges } = useShellBadges();
  return <output data-testid="chat-badge">{badges.chat}</output>;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    <ShellBadgesProvider>
      {children}
      <BadgeProbe />
    </ShellBadgesProvider>
  </NextIntlClientProvider>
);

beforeEach(() => {
  api.mockReset();
  routes = [];
  api.mockImplementation(async (path: string, init?: RequestInit & { json?: unknown }) => {
    for (const route of routes) {
      const result = route(path, init);
      if (result) return result;
    }
    return fail(500, undefined, 'unexpected');
  });
  rt.handlers.clear();
  rt.emitted.length = 0;
  rt.joinAck = { ok: true };
  nav.search = '';
  nav.replace.mockReset();
  nav.push.mockReset();
  Object.values(toasts).forEach((fn) => fn.mockReset());
});

afterEach(() => {
  vi.useRealTimers();
});

// ── lib/chat ─────────────────────────────────────────────────────────────────────────────

describe('lib/chat', () => {
  it('orders bigint ids as numbers and merges by id without duplicates', () => {
    expect(compareMessageIds('9', '10')).toBeLessThan(0);
    expect(compareMessageIds('100', '99')).toBeGreaterThan(0);
    const merged = mergeMessages([msg(9), msg(10)], [msg(100), msg(10, { body: 'editado' }), msg(2)]);
    expect(merged.map((m) => m.id)).toEqual(['2', '9', '10', '100']);
    expect(merged.find((m) => m.id === '10')?.body).toBe('editado');
  });

  it('keeps live messages that arrived before the first page and prepends older pages', () => {
    let state = messagesReducer(INITIAL_MESSAGES_STATE, { type: 'upsert', items: [msg(31)] });
    state = messagesReducer(state, { type: 'initial', items: [msg(29), msg(30), msg(31)], hasMore: true });
    expect(state.items.map((m) => m.id)).toEqual(['29', '30', '31']);
    expect(state.hasOlder).toBe(true);
    state = messagesReducer(state, { type: 'older', items: [msg(27), msg(28)], hasMore: false });
    expect(state.items.map((m) => m.id)).toEqual(['27', '28', '29', '30', '31']);
    expect(state.hasOlder).toBe(false);
    state = messagesReducer(state, { type: 'deleted', messageId: '28' });
    expect(state.items[1]).toMatchObject({ body: null, reactions: [] });
    expect(state.items[1]?.deletedAt).toBeTruthy();
  });

  it('applies reaction counts and only flips reactedByMe for my own action', () => {
    const base = msg(5, { reactions: [{ emoji: '👍', count: 1, reactedByMe: true }] });
    const state = { ...INITIAL_MESSAGES_STATE, status: 'ready' as const, items: [base] };
    const payload = { conversationId: CONV, kind: 'group' as const, messageId: '5', emoji: '🔥', added: true, reactions: [{ emoji: '👍', count: 1 }, { emoji: '🔥', count: 1 }] };
    const fromAna = messagesReducer(state, { type: 'reaction', payload: { ...payload, actorId: ANA }, myId: ME });
    expect(fromAna.items[0]?.reactions).toEqual([
      { emoji: '👍', count: 1, reactedByMe: true },
      { emoji: '🔥', count: 1, reactedByMe: false },
    ]);
    const fromMe = messagesReducer(state, { type: 'reaction', payload: { ...payload, actorId: ME }, myId: ME });
    expect(fromMe.items[0]?.reactions[1]).toEqual({ emoji: '🔥', count: 1, reactedByMe: true });
  });

  it('moves the conversation to the top on activity and counts unread only when it should', () => {
    const list = [summary('a'), summary('b'), summary('c', { unreadCount: CHAT_UNREAD_CAP })];
    const activity = (id: string, p: ChatMessagePreview | null, lastMessageId = '11') => ({
      conversationId: id,
      kind: 'group' as const,
      lastMessageId,
      lastMessageAt: NOW,
      preview: p,
    });
    const moved = applyActivity(list, activity('b', preview('11')), { myId: ME })!;
    expect(moved.map((c) => c.id)).toEqual(['b', 'a', 'c']);
    expect(moved[0]).toMatchObject({ unreadCount: 1, lastMessage: { body: 'Texto 11' } });
    expect(applyActivity(list, activity('b', preview('11', { senderId: ME })), { myId: ME })![0]?.unreadCount).toBe(0);
    expect(applyActivity(list, activity('b', preview('11')), { myId: ME, viewingId: 'b' })![0]?.unreadCount).toBe(0);
    expect(applyActivity([summary('b', { isMuted: true })], activity('b', preview('11')), { myId: ME })![0]?.unreadCount).toBe(0);
    expect(applyActivity(list, activity('b', preview('11', { hidden: true, body: null })), { myId: ME })![0]?.unreadCount).toBe(0);
    expect(applyActivity(list, activity('c', preview('11')), { myId: ME })![0]?.unreadCount).toBe(CHAT_UNREAD_CAP);
    // An edit of the last message keeps the row where it was.
    const edited = applyActivity(list, activity('b', preview('10', { body: 'cambiado' }), '10'), { myId: ME })!;
    expect(edited.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(edited[1]).toMatchObject({ unreadCount: 0, lastMessage: { body: 'cambiado' } });
    expect(applyActivity(list, activity('zzz', preview('11')), { myId: ME })).toBeNull();
  });

  it('caps the unread badge at 99+', () => {
    expect(formatUnread(0)).toBeNull();
    expect(formatUnread(7)).toBe('7');
    expect(formatUnread(99)).toBe('99');
    expect(formatUnread(CHAT_UNREAD_CAP)).toBe('99+');
  });

  it('builds mute instants, "until I unmute" included', () => {
    const now = Date.UTC(2026, 10, 28, 10);
    expect(muteUntil('1h', now)).toBe('2026-11-28T11:00:00.000Z');
    expect(muteUntil('8h', now)).toBe('2026-11-28T18:00:00.000Z');
    expect(muteUntil('1d', now)).toBe('2026-11-29T10:00:00.000Z');
    expect(muteUntil('forever', now)).toBe(MUTE_FOREVER);
    expect(isMutedForever(MUTE_FOREVER)).toBe(true);
    expect(isMutedForever('2026-11-29T10:00:00.000Z')).toBe(false);
  });

  it('allows editing my own recent messages and deleting mine or, as a moderator, others', () => {
    const d = detail();
    const mine = msg(1, { sender: { userId: ME, name: 'Yo', avatarPathBase: null } });
    expect(canEditMessage(mine, ME, d)).toBe(true);
    expect(canEditMessage({ ...mine, createdAt: new Date(Date.now() - 16 * 60_000).toISOString() }, ME, d)).toBe(false);
    expect(canEditMessage(msg(2), ME, d)).toBe(false);
    expect(canDeleteMessage(mine, ME, d)).toBe(true);
    expect(canDeleteMessage(msg(2), ME, d)).toBe(false);
    const moderator = detail({ permissions: { canWrite: true, reason: null, canModerate: true } });
    expect(canDeleteMessage(msg(2), ME, moderator)).toBe(true);
    expect(canDeleteMessage(msg(2), ME, { ...moderator, kind: 'dm' })).toBe(false);
    expect(canDeleteMessage(msg(2, { hidden: true }), ME, moderator)).toBe(false);
  });

  it('reads the entry-point targets and send errors', () => {
    expect(readChatTarget(new URLSearchParams(`user=${ANA}`))).toEqual({ kind: 'dm', userId: ANA });
    expect(readChatTarget(new URLSearchParams(`group=${GROUP}`))).toEqual({ kind: 'group', groupId: GROUP });
    expect(readChatTarget(new URLSearchParams('kind=dm'))).toBeNull();
    expect(sendError(fail(429, { reason: 'rate_limited', retryAfter: 4.2 }), false)).toEqual({ key: 'rateLimited', seconds: 5 });
    expect(sendError(fail(403, { reason: 'not_friends' }), false)).toEqual({ key: 'readOnly', reason: 'not_friends' });
    expect(sendError(fail(400, { field: 'replyToId', code: 'not_found' }), false)).toEqual({ key: 'replyGone' });
    expect(sendError(fail(0, undefined, 'network'), false)).toEqual({ key: 'network' });
  });
});

// ── Conversation list ────────────────────────────────────────────────────────────────────

const LIST = '/api/private/conversations?limit=20';

describe('conversation list', () => {
  it('renders rows in order with translated previews, 99+ and the muted icon', async () => {
    const dm = summary('d1', {
      kind: 'dm',
      group: null,
      otherUser: { userId: ANA, name: 'Ana García', avatarPathBase: null, municipality: null, primarySport: 'trail' },
      lastMessage: preview('5', { senderId: ME, body: 'nos vemos' }),
      unreadCount: CHAT_UNREAD_CAP,
    });
    const items = [
      dm,
      summary('g1', { lastMessage: preview('6', { hidden: true, body: null }) }),
      summary('g2', { lastMessage: preview('7', { deleted: true, body: null }), isMuted: true, unreadCount: 3 }),
      summary('g3', { lastMessage: preview('8', { kind: 'system', systemCode: 'member_joined', subjectName: 'Luis', body: null, senderId: null }) }),
      summary('g4', { lastMessage: preview('9', { body: null, hasImage: true }) }),
    ];
    routes.push((path) => (path === LIST ? ok({ items, nextCursor: null }) : undefined));
    render(<ChatView />, { wrapper });
    const rows = await screen.findAllByTestId('conversation-row');
    expect(rows.map((r) => r.getAttribute('data-conversation-id'))).toEqual(['d1', 'g1', 'g2', 'g3', 'g4']);
    expect(rows[0]).toHaveAttribute('href', '/es/private/chat/d1');
    const previews = screen.getAllByTestId('conversation-preview').map((p) => p.textContent);
    expect(previews).toEqual(['Tú: nos vemos', 'Mensaje oculto', 'Mensaje eliminado', 'Luis se ha unido', 'Ana: Foto']);
    expect(within(rows[0]!).getByTestId('unread-count')).toHaveTextContent('99+');
    // Muted: icon + label, no unread bubble.
    expect(within(rows[2]!).getByText('Silenciada')).toBeInTheDocument();
    expect(within(rows[2]!).queryByTestId('unread-count')).not.toBeInTheDocument();
  });

  it('moves a row to the top on conversation:activity and updates preview and unread', async () => {
    routes.push((path) => (path === LIST ? ok({ items: [summary('a'), summary('b')], nextCursor: null }) : undefined));
    render(<ChatView />, { wrapper });
    await screen.findAllByTestId('conversation-row');
    act(() =>
      rt.fire('conversation:activity', { conversationId: 'b', kind: 'group', lastMessageId: '11', lastMessageAt: NOW, preview: preview('11', { body: '¿Salimos?' }) })
    );
    const rows = screen.getAllByTestId('conversation-row');
    expect(rows.map((r) => r.getAttribute('data-conversation-id'))).toEqual(['b', 'a']);
    expect(within(rows[0]!).getByTestId('conversation-preview')).toHaveTextContent('Ana: ¿Salimos?');
    expect(within(rows[0]!).getByTestId('unread-count')).toHaveTextContent('1');
    // My own message: no unread.
    act(() =>
      rt.fire('conversation:activity', { conversationId: 'a', kind: 'group', lastMessageId: '12', lastMessageAt: NOW, preview: preview('12', { senderId: ME, body: 'Yo' }) })
    );
    const again = screen.getAllByTestId('conversation-row');
    expect(again[0]).toHaveAttribute('data-conversation-id', 'a');
    expect(within(again[0]!).queryByTestId('unread-count')).not.toBeInTheDocument();
  });

  it('refetches the first page for activity in a conversation that is not loaded', async () => {
    let first = true;
    routes.push((path) => {
      if (path !== LIST) return undefined;
      const items = first ? [summary('a')] : [summary('new'), summary('a')];
      first = false;
      return ok({ items, nextCursor: null });
    });
    render(<ChatView />, { wrapper });
    await screen.findAllByTestId('conversation-row');
    act(() => rt.fire('conversation:activity', { conversationId: 'new', kind: 'dm', lastMessageId: '1', lastMessageAt: NOW, preview: preview('1') }));
    await waitFor(() => expect(screen.getAllByTestId('conversation-row')).toHaveLength(2));
    expect(screen.getAllByTestId('conversation-row')[0]).toHaveAttribute('data-conversation-id', 'new');
  });

  it('shows the empty state with CTAs and writes the filter to the URL', async () => {
    routes.push((path) => (path.startsWith('/api/private/conversations?') ? ok({ items: [], nextCursor: null }) : undefined));
    render(<ChatView />, { wrapper });
    expect(await screen.findByRole('heading', { name: es.chat.list.empty.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: es.chat.list.empty.findFriends })).toHaveAttribute('href', '/es/private/people');
    expect(screen.getByRole('link', { name: es.chat.list.empty.exploreGroups })).toHaveAttribute('href', '/es/private/groups');
    fireEvent.click(screen.getByRole('button', { name: es.chat.filters.group }));
    expect(nav.replace).toHaveBeenCalledWith('/es/private/chat?kind=group', { scroll: false });
  });

  it('filters by kind from the URL', async () => {
    nav.search = 'kind=dm';
    routes.push((path) => (path === '/api/private/conversations?kind=dm&limit=20' ? ok({ items: [], nextCursor: null }) : undefined));
    render(<ChatView />, { wrapper });
    expect(await screen.findByText(es.chat.list.emptyFiltered.dm)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: es.chat.filters.dm })).toHaveAttribute('aria-pressed', 'true');
  });
});

// ── Entry points ─────────────────────────────────────────────────────────────────────────

describe('opening a chat from a profile, group or meetup', () => {
  it('opens the DM from a profile (?user=) and replaces the URL with the thread', async () => {
    nav.search = `user=${ANA}`;
    routes.push((path, init) => (path === '/api/private/conversations/dm' && init?.method === 'POST' ? ok(detail({ id: CONV, kind: 'dm' }), 201) : undefined));
    render(<ChatView />, { wrapper });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/es/private/chat/${CONV}`));
    expect(calls()[0]).toMatchObject({ path: '/api/private/conversations/dm', method: 'POST', json: { userId: ANA } });
  });

  it('explains why a DM cannot be opened', async () => {
    nav.search = `user=${ANA}`;
    routes.push((path) => (path === '/api/private/conversations/dm' ? fail(403, { reason: 'not_friends' }) : undefined));
    render(<ChatView />, { wrapper });
    expect(await screen.findByText(es.chat.open.errors.not_friends)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: es.chat.open.backToList })).toHaveAttribute('href', '/es/private/chat');
  });

  it('finds the group conversation in the list, page by page', async () => {
    nav.search = `group=${GROUP}`;
    routes.push((path) => {
      if (path === '/api/private/conversations?kind=group&limit=50') return ok({ items: [summary('x', { group: { ...summary('x').group!, id: OTHER } })], nextCursor: 'c2' });
      if (path === '/api/private/conversations?kind=group&limit=50&cursor=c2') return ok({ items: [summary(CONV)], nextCursor: null });
      return undefined;
    });
    render(<ChatView />, { wrapper });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/es/private/chat/${CONV}`));
  });
});

// ── Thread ───────────────────────────────────────────────────────────────────────────────

const BASE = `/api/private/conversations/${CONV}`;

function threadRoutes({ d = detail(), page = { items: [msg(10), msg(11)], hasMore: false } } = {}) {
  routes.push((path, init) => {
    if (path === BASE && (!init?.method || init.method === 'GET')) return ok(d);
    if (path === `${BASE}/messages` && (!init?.method || init.method === 'GET')) return ok(page);
    if (path.startsWith(`${BASE}/messages?after=`)) return ok({ items: [], hasMore: false });
    if (path === `${BASE}/read`) return ok({ conversationId: CONV, lastReadMessageId: (init?.json as { messageId: string }).messageId, unreadCount: 0, chat: { conversations: 2, messages: 5 } });
    return undefined;
  });
}

const renderThread = () => render(<ChatThread conversationId={CONV} />, { wrapper });

describe('chat thread', () => {
  it('renders user, system, hidden and deleted messages and joins / leaves the room', async () => {
    threadRoutes({
      page: {
        items: [
          msg(10, { editedAt: NOW }),
          msg(11, { kind: 'system', sender: null, subject: { userId: OTHER, name: 'Luis', avatarPathBase: null }, systemCode: 'member_joined', body: null }),
          msg(12, { hidden: true, sender: null, body: null }),
          msg(13, { deletedAt: NOW, body: null }),
          msg(14, { kind: 'system', sender: null, systemCode: 'meetup_cancelled', body: null, data: { reason: 'Tormenta' } }),
        ],
        hasMore: false,
      },
    });
    const { unmount } = renderThread();
    expect(await screen.findByText('Hola 10')).toBeInTheDocument();
    expect(screen.getByText(es.chat.message.edited)).toBeInTheDocument();
    expect(screen.getByText('Luis se ha unido al grupo')).toBeInTheDocument();
    expect(screen.getByText('La cita se ha cancelado: «Tormenta»')).toBeInTheDocument();
    expect(screen.getByTestId('hidden-message')).toHaveTextContent(es.chat.message.hidden);
    expect(screen.getByTestId('deleted-message')).toHaveTextContent(es.chat.message.deleted);
    expect(screen.getByRole('log', { name: es.chat.thread.log })).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: es.chat.thread.today })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Trail Sierra Norte');
    expect(rt.emitted).toContainEqual({ event: 'conversation:join', payload: { conversationId: CONV } });
    unmount();
    expect(rt.emitted).toContainEqual({ event: 'conversation:leave', payload: { conversationId: CONV } });
  });

  it('catches up with after=<last id> after joining, until hasMore is false, without duplicates', async () => {
    routes.push((path) => {
      if (path === `${BASE}/messages?after=11`) return ok({ items: [msg(11), msg(12)], hasMore: true });
      if (path === `${BASE}/messages?after=12`) return ok({ items: [msg(13)], hasMore: false });
      return undefined;
    });
    threadRoutes();
    renderThread();
    expect(await screen.findByText('Hola 13')).toBeInTheDocument();
    expect(screen.getAllByText('Hola 11')).toHaveLength(1);
    // Focus is the fallback trigger (realtime down, sleeping tab).
    routes.unshift((path) => (path === `${BASE}/messages?after=13` ? ok({ items: [msg(14)], hasMore: false }) : undefined));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByText('Hola 14')).toBeInTheDocument();
  });

  it('loads older messages with before=<first id>', async () => {
    routes.push((path) => (path === `${BASE}/messages?before=10` ? ok({ items: [msg(8), msg(9)], hasMore: false }) : undefined));
    threadRoutes({ page: { items: [msg(10), msg(11)], hasMore: true } });
    renderThread();
    fireEvent.click(await screen.findByRole('button', { name: es.chat.thread.loadOlder }));
    expect(await screen.findByText('Hola 8')).toBeInTheDocument();
    expect(screen.getByText(es.chat.thread.start)).toBeInTheDocument();
    const order = screen.getAllByTestId('message-bubble').map((b) => b.textContent);
    expect(order[0]).toContain('Hola 8');
  });

  it('applies live new, edited, deleted and reaction events of this conversation only', async () => {
    threadRoutes();
    renderThread();
    await screen.findByText('Hola 11');
    act(() => rt.fire('message:new', { conversationId: CONV, kind: 'group', message: msg(12, { body: 'en directo' }) }));
    act(() => rt.fire('message:new', { conversationId: OTHER, kind: 'group', message: msg(99, { body: 'otro chat' }) }));
    act(() => rt.fire('message:new', { conversationId: CONV, kind: 'group', message: msg(12, { body: 'en directo' }) }));
    expect(screen.getAllByText('en directo')).toHaveLength(1);
    expect(screen.queryByText('otro chat')).not.toBeInTheDocument();
    act(() => rt.fire('message:edited', { conversationId: CONV, kind: 'group', message: msg(10, { body: 'corregido', editedAt: NOW }) }));
    expect(screen.getByText('corregido')).toBeInTheDocument();
    act(() => rt.fire('message:deleted', { conversationId: CONV, kind: 'group', messageId: '11' }));
    expect(screen.queryByText('Hola 11')).not.toBeInTheDocument();
    expect(screen.getByTestId('deleted-message')).toBeInTheDocument();
    act(() =>
      rt.fire('message:reaction', { conversationId: CONV, kind: 'group', messageId: '12', reactions: [{ emoji: '🔥', count: 2 }], actorId: ANA, emoji: '🔥', added: true })
    );
    expect(screen.getByRole('button', { name: '🔥: 2 reacciones' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('sends with Enter, adds a line with Shift+Enter and disables Send while empty', async () => {
    threadRoutes();
    routes.unshift((path, init) =>
      path === `${BASE}/messages` && init?.method === 'POST'
        ? ok(msg(12, { body: (init.json as { body: string }).body, sender: { userId: ME, name: 'Yo', avatarPathBase: null } }), 201)
        : undefined
    );
    renderThread();
    const field = await screen.findByLabelText(es.chat.composer.label);
    expect(screen.getByRole('button', { name: es.chat.composer.send })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Hola equipo' } });
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
    expect(calls().some((c) => c.method === 'POST' && c.path === `${BASE}/messages`)).toBe(false);
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(calls().find((c) => c.method === 'POST' && c.path === `${BASE}/messages`)?.json).toEqual({ body: 'Hola equipo' }));
    expect(await screen.findByText('Hola equipo')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('pending-message')).not.toBeInTheDocument());
    expect(field).toHaveValue('');
  });

  it('shows the counter near the limit and blocks messages that are too long', async () => {
    threadRoutes();
    renderThread();
    const field = await screen.findByLabelText(es.chat.composer.label);
    fireEvent.change(field, { target: { value: 'a'.repeat(MESSAGE_MAX_LENGTH - 100) } });
    expect(screen.getByText(`${MESSAGE_MAX_LENGTH - 100} de ${MESSAGE_MAX_LENGTH} caracteres`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: es.chat.composer.send })).toBeEnabled();
    fireEvent.change(field, { target: { value: 'a'.repeat(MESSAGE_MAX_LENGTH + 1) } });
    expect(screen.getByRole('button', { name: es.chat.composer.send })).toBeDisabled();
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('marks a failed send, retries it and explains a 429', async () => {
    threadRoutes();
    let attempts = 0;
    routes.unshift((path, init) => {
      if (path !== `${BASE}/messages` || init?.method !== 'POST') return undefined;
      attempts += 1;
      if (attempts === 1) return fail(0, undefined, 'network');
      if (attempts === 2) return fail(429, { reason: 'rate_limited', retryAfter: 7 });
      return ok(msg(12, { body: 'reintento', sender: { userId: ME, name: 'Yo', avatarPathBase: null } }), 201);
    });
    renderThread();
    const field = await screen.findByLabelText(es.chat.composer.label);
    fireEvent.change(field, { target: { value: 'reintento' } });
    fireEvent.click(screen.getByRole('button', { name: es.chat.composer.send }));
    const pending = await screen.findByTestId('pending-message');
    await waitFor(() => expect(pending).toHaveAttribute('data-status', 'failed'));
    expect(within(pending).getByText(/Sin conexión/)).toBeInTheDocument();
    fireEvent.click(within(pending).getByRole('button', { name: es.chat.message.retry }));
    expect(await screen.findAllByText('Vas muy rápido. Espera 7 s y vuelve a intentarlo.', { exact: false })).not.toHaveLength(0);
    fireEvent.click(within(screen.getByTestId('pending-message')).getByRole('button', { name: es.chat.message.retry }));
    await waitFor(() => expect(screen.queryByTestId('pending-message')).not.toBeInTheDocument());
    expect(screen.getByText('reintento')).toBeInTheDocument();
  });

  it.each(['not_friends', 'user_not_available', 'meetup_cancelled'] as const)('shows the read-only banner for %s', async (reason) => {
    threadRoutes({ d: detail({ permissions: { canWrite: false, reason, canModerate: false } }) });
    renderThread();
    expect(await screen.findByTestId('read-only-banner')).toHaveTextContent(es.chat.readOnly[reason]);
    expect(screen.queryByLabelText(es.chat.composer.label)).not.toBeInTheDocument();
    // Read-only: no reply / react actions.
    await screen.findByText('Hola 11');
    expect(screen.queryByRole('button', { name: es.chat.message.actions })).not.toBeInTheDocument();
  });

  it('falls back to a generic read-only text', () => {
    render(<ReadOnlyBanner reason="something_new" />, { wrapper });
    expect(screen.getByTestId('read-only-banner')).toHaveTextContent(es.chat.readOnly.read_only);
  });

  it('shows who is typing from typing events', async () => {
    threadRoutes();
    renderThread();
    await screen.findByText('Hola 11');
    act(() => rt.fire('typing', { conversationId: CONV, userId: ANA, isTyping: true }));
    expect(screen.getByTestId('typing-indicator')).toHaveTextContent('Ana García está escribiendo…');
    act(() => rt.fire('typing', { conversationId: CONV, userId: ME, isTyping: true }));
    expect(screen.getByTestId('typing-indicator')).toHaveTextContent('Ana García está escribiendo…');
    act(() => rt.fire('typing', { conversationId: CONV, userId: ANA, isTyping: false }));
    expect(screen.getByTestId('typing-indicator')).toHaveTextContent('');
  });

  it('moves the read watermark to the newest message and updates the chat badge', async () => {
    threadRoutes();
    renderThread();
    await waitFor(() => expect(calls().find((c) => c.path === `${BASE}/read`)?.json).toEqual({ messageId: '11' }));
    await waitFor(() => expect(screen.getByTestId('chat-badge')).toHaveTextContent('2'));
    act(() => rt.fire('message:new', { conversationId: CONV, kind: 'group', message: msg(12) }));
    await waitFor(() => expect(calls().filter((c) => c.path === `${BASE}/read`).map((c) => c.json)).toEqual([{ messageId: '11' }, { messageId: '12' }]));
  });

  it('does not re-mark what was already read', async () => {
    threadRoutes({ d: detail({ membership: { joinedAt: NOW, lastReadMessageId: '11', lastReadAt: NOW } }) });
    renderThread();
    await screen.findByText('Hola 11');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(calls().some((c) => c.path === `${BASE}/read`)).toBe(false);
  });

  it('mutes from the header menu with PATCH mutedUntil', async () => {
    threadRoutes();
    routes.unshift((path, init) =>
      path === BASE && init?.method === 'PATCH' ? ok({ conversationId: CONV, mutedUntil: (init.json as { mutedUntil: string }).mutedUntil, isMuted: true }) : undefined
    );
    routes.push((path) => (path === '/api/private/chat/unread-count' ? ok({ conversations: 0, messages: 0 }) : undefined));
    renderThread();
    fireEvent.click(await screen.findByRole('button', { name: es.chat.mute.menu }));
    fireEvent.click(screen.getByRole('menuitem', { name: es.chat.mute.options.forever }));
    await waitFor(() => expect(calls().find((c) => c.method === 'PATCH')?.json).toEqual({ mutedUntil: MUTE_FOREVER }));
    expect(toasts.success).toHaveBeenCalledWith(es.chat.mute.saved);
    expect(await screen.findByRole('button', { name: `${es.chat.mute.menu} (${es.chat.mute.mutedForever})` })).toBeInTheDocument();
  });

  it('deletes my message after confirming and reacts through the message menu', async () => {
    const mine = { userId: ME, name: 'Yo', avatarPathBase: null };
    threadRoutes({ page: { items: [msg(10, { sender: mine })], hasMore: false } });
    routes.unshift((path, init) => {
      if (path === `${BASE}/messages/10` && init?.method === 'DELETE') return ok({ id: '10', conversationId: CONV, deleted: true });
      if (path === `${BASE}/messages/10/reactions` && init?.method === 'PUT') return ok({ messageId: '10', reactions: [{ emoji: '💪', count: 1, reactedByMe: true }] });
      return undefined;
    });
    renderThread();
    fireEvent.click(await screen.findByRole('button', { name: es.chat.message.actions }));
    const menu = screen.getByTestId('message-menu');
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'Reaccionar con 💪' }));
    expect(await screen.findByRole('button', { name: '💪: 1 reacción' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls().find((c) => c.method === 'PUT')?.json).toEqual({ emoji: '💪' });

    fireEvent.click(screen.getByRole('button', { name: es.chat.message.actions }));
    fireEvent.click(within(screen.getByTestId('message-menu')).getByRole('menuitem', { name: es.chat.message.delete }));
    fireEvent.click(await screen.findByRole('button', { name: es.chat.deleteDialog.confirm }));
    expect(await screen.findByTestId('deleted-message')).toBeInTheDocument();
  });

  it('edits my message from the menu with PATCH and replies with replyToId', async () => {
    const mine = { userId: ME, name: 'Yo', avatarPathBase: null };
    threadRoutes({ page: { items: [msg(10), msg(11, { sender: mine, body: 'Typo' })], hasMore: false } });
    routes.unshift((path, init) => {
      if (path === `${BASE}/messages/11` && init?.method === 'PATCH')
        return ok(msg(11, { sender: mine, body: (init.json as { body: string }).body, editedAt: NOW }));
      if (path === `${BASE}/messages` && init?.method === 'POST') return ok(msg(12, { sender: mine, body: 'Vale', replyTo: null }), 201);
      return undefined;
    });
    renderThread();
    await screen.findByText('Typo');
    const [othersMenu, myMenu] = screen.getAllByRole('button', { name: es.chat.message.actions });
    fireEvent.click(myMenu!);
    fireEvent.click(within(screen.getByTestId('message-menu')).getByRole('menuitem', { name: es.chat.message.edit }));
    const field = screen.getByLabelText(es.chat.composer.label);
    expect(field).toHaveValue('Typo');
    expect(screen.getByText(es.chat.edit.editing)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'Corregido' } });
    expect(field).toHaveValue('Corregido');
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(calls().find((c) => c.method === 'PATCH')?.json).toEqual({ body: 'Corregido' }));
    expect(await screen.findByText('Corregido')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(es.chat.edit.editing)).not.toBeInTheDocument());

    fireEvent.click(othersMenu!);
    fireEvent.click(within(screen.getByTestId('message-menu')).getByRole('menuitem', { name: es.chat.message.reply }));
    expect(screen.getByTestId('reply-chip')).toHaveTextContent('Respondiendo a Ana García');
    fireEvent.change(field, { target: { value: 'Vale' } });
    fireEvent.click(screen.getByRole('button', { name: es.chat.composer.send }));
    await waitFor(() => expect(calls().find((c) => c.method === 'POST' && c.path === `${BASE}/messages`)?.json).toEqual({ body: 'Vale', replyToId: '10' }));
    expect(screen.queryByTestId('reply-chip')).not.toBeInTheDocument();
  });

  it('shows the not-found state for a conversation I cannot see', async () => {
    routes.push((path) => (path === BASE ? fail(404, { reason: 'conversation_not_found' }) : undefined));
    routes.push((path) => (path === `${BASE}/messages` ? fail(404, { reason: 'conversation_not_found' }) : undefined));
    renderThread();
    expect(await screen.findByRole('heading', { name: es.chat.thread.notFound.title })).toBeInTheDocument();
  });
});

// ── Typing emit ──────────────────────────────────────────────────────────────────────────

describe('useTyping', () => {
  it('throttles typing:true and sends typing:false after 3 s idle', () => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => useTyping(CONV, ME));
    const typingEmits = () => rt.emitted.filter((e) => e.event === 'typing').map((e) => (e.payload as { isTyping: boolean }).isTyping);
    act(() => {
      result.current.notifyTyping();
      result.current.notifyTyping();
      result.current.notifyTyping();
    });
    expect(typingEmits()).toEqual([true]);
    act(() => vi.advanceTimersByTime(TYPING_IDLE_MS - 1));
    expect(typingEmits()).toEqual([true]);
    act(() => vi.advanceTimersByTime(1));
    expect(typingEmits()).toEqual([true, false]);
    act(() => result.current.notifyTyping());
    expect(typingEmits()).toEqual([true, false, true]);
    unmount();
    expect(typingEmits()).toEqual([true, false, true, false]);
  });
});

// ── Redesign: list, composer, header, pinned meetup, gestures, panes ─────────────────────

function touchAt(el: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y = 100) {
  fireEvent[type](el, { pointerType: 'touch', pointerId: 1, clientX: x, clientY: y, isPrimary: true });
}

function withMedia(match: string | null) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: match !== null && query.includes(match),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

describe('chat redesign: conversation list', () => {
  it('filters the loaded rows by title, ignoring accents', async () => {
    const items = [summary('a', { group: { id: 'g-a', slug: 'a', name: 'Ruta Ángeles', mainImagePathBase: null, memberCount: 3 } }), summary('b')];
    routes.push((path) => (path === LIST ? ok({ items, nextCursor: null }) : undefined));
    render(<ChatView />, { wrapper });
    await screen.findAllByTestId('conversation-row');
    fireEvent.change(screen.getByLabelText(es.chat.list.search), { target: { value: 'angeles' } });
    expect(screen.getAllByTestId('conversation-row').map((r) => r.getAttribute('data-conversation-id'))).toEqual(['a']);
    fireEvent.change(screen.getByLabelText(es.chat.list.search), { target: { value: 'nadie' } });
    expect(screen.getByText(es.chat.list.searchEmpty.replace('{query}', 'nadie'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.chat.list.clearSearch }));
    expect(screen.getAllByTestId('conversation-row')).toHaveLength(2);
  });

  it('marks read with a swipe right and mutes from the row menu', async () => {
    const row = summary('a', { unreadCount: 3, lastMessage: preview('42') });
    routes.push((path, init) => {
      if (path === LIST) return ok({ items: [row], nextCursor: null });
      if (path === '/api/private/conversations/a/read') return ok({ conversationId: 'a', lastReadMessageId: '42', unreadCount: 0, chat: { conversations: 0, messages: 0 } });
      if (path === '/api/private/conversations/a' && init?.method === 'PATCH') return ok({ conversationId: 'a', mutedUntil: MUTE_FOREVER, isMuted: true });
      if (path === '/api/private/chat/unread-count') return ok({ conversations: 0, messages: 0 });
      return undefined;
    });
    render(<ChatView />, { wrapper });
    const link = await screen.findByTestId('conversation-row');
    expect(within(link).getByTestId('unread-count')).toHaveTextContent('3');
    const surface = screen.getByTestId('swipe-row').lastElementChild!;
    touchAt(surface, 'pointerDown', 10);
    touchAt(surface, 'pointerMove', 40);
    touchAt(surface, 'pointerMove', 160);
    touchAt(surface, 'pointerUp', 160);
    await waitFor(() => expect(calls().find((c) => c.path === '/api/private/conversations/a/read')?.json).toEqual({ messageId: '42' }));
    await waitFor(() => expect(within(screen.getByTestId('conversation-row')).queryByTestId('unread-count')).not.toBeInTheDocument());

    // A later tap (pointer down first) is never swallowed by the earlier swipe.
    touchAt(surface, 'pointerDown', 50);
    touchAt(surface, 'pointerUp', 50);
    fireEvent.click(screen.getByRole('button', { name: es.chat.list.rowActions.replace('{title}', 'Grupo a') }));
    fireEvent.click(await screen.findByRole('menuitem', { name: es.chat.swipe.mute }));
    await waitFor(() => expect(calls().find((c) => c.method === 'PATCH')?.json).toEqual({ mutedUntil: MUTE_FOREVER }));
    expect(await screen.findByText(es.chat.list.muted)).toBeInTheDocument();
  });
});

describe('chat redesign: thread', () => {
  it('readies the Sun send button only with content, inside a pill with the photo button', async () => {
    threadRoutes();
    renderThread();
    const field = await screen.findByLabelText(es.chat.composer.label);
    const send = screen.getByRole('button', { name: es.chat.composer.send });
    expect(send).toHaveClass('bg-sun');
    expect(send).not.toHaveAttribute('data-ready');
    expect(field.closest('[data-testid="composer-pill"]')).toContainElement(screen.getByRole('button', { name: es.chat.composer.attach }));
    fireEvent.change(field, { target: { value: 'Hola' } });
    expect(send).toHaveAttribute('data-ready', 'true');
  });

  it('says who is typing in the header subtitle', async () => {
    threadRoutes();
    renderThread();
    await screen.findByText('Hola 11');
    act(() => rt.fire('typing', { conversationId: CONV, userId: ANA, isTyping: true }));
    expect(await screen.findByTestId('header-typing')).toHaveTextContent('Ana García está escribiendo…');
  });

  it('pins the meetup of a meetup chat with my status, and joins from it', async () => {
    const meetupRef = {
      id: 'm1',
      slug: 'm1',
      title: 'Rodaje al alba',
      sport: 'running' as const,
      startsAt: NOW,
      timezone: 'Europe/Madrid',
      status: 'scheduled' as const,
      mainImagePathBase: null,
      group: null,
    };
    threadRoutes({ d: detail({ kind: 'meetup', group: null, meetup: meetupRef }) });
    const meetup = {
      ...meetupRef,
      municipality: { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid' },
      meetingPointName: 'Puerta del Sol',
      counts: { signedUp: 4, guests: 0, waitlisted: 0, capacity: 10 },
      myStatus: null,
      isOrganizer: false,
      cancelledAt: null,
      cancellationReason: null,
    };
    routes.unshift((path, init) => {
      if (path === '/api/private/meetups/m1') return ok(meetup);
      if (path === '/api/private/meetups/m1/rsvp' && init?.method === 'PUT')
        return ok({ meetupId: 'm1', status: 'signed_up', waitlistPosition: null, changed: true, counts: { ...meetup.counts, signedUp: 5 } });
      return undefined;
    });
    renderThread();
    const pin = await screen.findByTestId('pinned-meetup');
    expect(pin).toHaveTextContent('Puerta del Sol');
    expect(pin).toHaveTextContent('4 de 10 plazas');
    fireEvent.click(within(pin).getByRole('button', { name: es.chat.pinned.join }));
    await waitFor(() => expect(within(screen.getByTestId('pinned-meetup')).getByText(es.meetups.myStatus.signed_up)).toBeInTheDocument());
    expect(screen.getByTestId('pinned-meetup')).toHaveTextContent('5 de 10 plazas');

    fireEvent.click(within(screen.getByTestId('pinned-meetup')).getByRole('button', { name: es.chat.pinned.collapse }));
    expect(screen.getByTestId('pinned-meetup')).not.toHaveTextContent('Puerta del Sol');
  });

  it('shows the next meetup of a group chat, and nothing when there is none', async () => {
    threadRoutes();
    routes.unshift((path) =>
      path.startsWith('/api/private/meetups?') && path.includes(`groupId=${GROUP}`) ? ok({ items: [], nextCursor: null }) : undefined
    );
    renderThread();
    await screen.findByText('Hola 11');
    await waitFor(() => expect(calls().some((c) => c.path.includes(`groupId=${GROUP}`))).toBe(true));
    expect(screen.queryByTestId('pinned-meetup')).not.toBeInTheDocument();
  });

  it('replies with a swipe right on a bubble and reacts with a double tap', async () => {
    threadRoutes();
    routes.unshift((path, init) =>
      path === `${BASE}/messages/10/reactions` && init?.method === 'PUT'
        ? ok({ messageId: '10', reactions: [{ emoji: REACTION_EMOJIS[0], count: 1, reactedByMe: true }] })
        : undefined
    );
    renderThread();
    await screen.findByText('Hola 10');
    const column = screen.getAllByTestId('message-bubble')[0]!.parentElement!.parentElement!;
    touchAt(column, 'pointerDown', 10);
    touchAt(column, 'pointerMove', 30);
    touchAt(column, 'pointerMove', 90);
    expect(screen.getByTestId('swipe-reply-hint')).toBeInTheDocument();
    touchAt(column, 'pointerUp', 90);
    expect(await screen.findByTestId('reply-chip')).toHaveTextContent('Respondiendo a Ana García');

    touchAt(column, 'pointerDown', 10);
    touchAt(column, 'pointerUp', 10);
    touchAt(column, 'pointerDown', 10);
    touchAt(column, 'pointerUp', 10);
    await waitFor(() => expect(calls().find((c) => c.method === 'PUT')?.json).toEqual({ emoji: REACTION_EMOJIS[0] }));
  });

  it('copies a message from its menu', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    threadRoutes();
    renderThread();
    await screen.findByText('Hola 10');
    fireEvent.click(screen.getAllByRole('button', { name: es.chat.message.actions })[0]!);
    fireEvent.click(within(screen.getByTestId('message-menu')).getByRole('menuitem', { name: es.chat.message.copy }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Hola 10'));
    expect(toasts.success).toHaveBeenCalledWith(es.chat.message.copied);
  });
});

describe('chat redesign: two panes', () => {
  it('puts the list beside an empty "pick a conversation" panel from lg', async () => {
    const restoreMedia = withMedia('min-width: 64rem');
    try {
      routes.push((path) => (path === LIST ? ok({ items: [summary('a')], nextCursor: null }) : undefined));
      render(
        <ChatPanes>
          <ChatView />
        </ChatPanes>,
        { wrapper }
      );
      expect(await screen.findByTestId('chat-list-pane')).toBeInTheDocument();
      expect(screen.getByTestId('pick-conversation')).toHaveTextContent(es.chat.thread.pickConversation);
      expect(await screen.findAllByTestId('conversation-row')).toHaveLength(1);
    } finally {
      restoreMedia();
    }
  });

  it('keeps one full-screen page at a time on phones', async () => {
    const restoreMedia = withMedia(null);
    try {
      routes.push((path) => (path === LIST ? ok({ items: [summary('a')], nextCursor: null }) : undefined));
      render(
        <ChatPanes>
          <ChatView />
        </ChatPanes>,
        { wrapper }
      );
      expect(await screen.findAllByTestId('conversation-row')).toHaveLength(1);
      expect(screen.queryByTestId('chat-list-pane')).not.toBeInTheDocument();
      expect(screen.queryByTestId('pick-conversation')).not.toBeInTheDocument();
    } finally {
      restoreMedia();
    }
  });

  it('reads the open conversation from the path', () => {
    expect(activeConversationId('/es/private/chat/abc')).toBe('abc');
    expect(activeConversationId('/es/private/chat')).toBeNull();
  });
});
