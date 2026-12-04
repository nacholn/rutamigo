import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_TYPES,
  SUPPORTED_LOCALES,
  type CursorPage,
  type NotificationItem,
  type NotificationType,
} from '@rutamigo/config';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { privateApi, type ApiResult } from '@/lib/api';
import {
  dedupeNotifications,
  groupNotifications,
  newestCreatedAt,
  notificationHref,
  notificationSection,
  notificationText,
  messageCount,
  othersCount,
  reminderWhen,
  preferencesErrorType,
  preferencesPatch,
  visibleNotificationCategories,
  type NotificationTranslator,
} from '@/lib/notifications';
import { ShellBadgesProvider, useShellBadges } from '@/contexts/ShellBadgesContext';
import { NotificationBadgeSync } from '@/hooks/useNotificationBadge';
import { NotificationsView } from '@/app/[locale]/private/notifications/NotificationsView';
import { NotificationPreferencesForm } from '@/app/[locale]/private/settings/notifications/NotificationPreferencesForm';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private/notifications',
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown): ApiResult<never> => ({ ok: false, error: 'Error', status, details });

const MESSAGES = { es, en, fr } as const;
const NOW = new Date('2026-11-27T10:00:00.000Z');
const ZONE = 'Europe/Madrid';

const ANA = { userId: 'u-ana', name: 'Ana García', avatarPathBase: null, municipality: null, primarySport: 'trail' as const };
const MEETUP = { meetupId: 'm1', meetupSlug: 'tirada-larga', title: 'Tirada larga', startsAt: '2026-12-05T08:00:00.000Z' };
const GROUP = { groupId: 'g1', groupSlug: 'trail-madrid', groupName: 'Trail Madrid' };

/** Sample `data` per type (FEATURE_NOTIFICATIONS.md). */
const SAMPLE_DATA: Record<NotificationType, Record<string, unknown>> = {
  friend_request: {},
  friend_accepted: {},
  group_join_request: GROUP,
  group_join_approved: GROUP,
  group_role_changed: { ...GROUP, role: 'admin' },
  group_invitation: { ...GROUP, invitationId: 'i1' },
  group_suggestion_approved: { suggestionId: 's1', ...GROUP },
  group_suggestion_rejected: { suggestionId: 's1', name: 'Corredores del Retiro', note: 'Ya existe uno parecido' },
  meetup_participant_joined: { ...MEETUP, status: 'going' },
  meetup_waitlist_promoted: MEETUP,
  meetup_updated: { ...MEETUP, changes: ['startsAt', 'meetingPoint'] },
  meetup_cancelled: { ...MEETUP, reason: 'Lluvia fuerte' },
  meetup_reactivated: MEETUP,
  meetup_comment: { ...MEETUP, commentId: 'c1', reply: true },
  meetup_reminder: { ...MEETUP, window: '24h', timezone: 'Europe/Madrid' },
  message: { conversationId: 'c1' },
  group_message: { conversationId: 'c2', ...GROUP },
  meetup_message: { conversationId: 'c3', ...MEETUP },
};

function item(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 'n1',
    type: 'meetup_comment',
    actor: ANA,
    relatedType: 'meetup',
    relatedId: 'm1',
    actionUrl: '/private/meetups/m1#comments',
    data: SAMPLE_DATA.meetup_comment,
    isRead: false,
    readAt: null,
    createdAt: '2026-11-27T09:00:00.000Z',
    ...overrides,
  };
}

/** Strict translator: a missing key or argument throws instead of printing the key. */
function translator(locale: keyof typeof MESSAGES): NotificationTranslator {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: 'notifications',
    onError: (error) => {
      throw error;
    },
  });
  return t as unknown as NotificationTranslator;
}

beforeEach(() => {
  api.mockReset();
  nav.push.mockReset();
  nav.search = '';
  Object.values(toasts).forEach((fn) => fn.mockReset());
});

describe('notification text', () => {
  it('renders every type in every locale, with and without actor', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const t = translator(locale);
      for (const type of NOTIFICATION_TYPES) {
        for (const actor of [ANA, null]) {
          const text = notificationText(t, item({ type, actor, data: SAMPLE_DATA[type] }), locale);
          expect(text, `${locale} ${type}`).toBeTruthy();
          expect(text, `${locale} ${type}`).not.toMatch(/[{}]|notifications\./);
          expect(text).not.toBe(t('fallback'));
        }
      }
    }
  });

  it('uses the actor, the titles and a fallback for missing actors', () => {
    const t = translator('es');
    expect(notificationText(t, item(), 'es')).toBe('Ana García te ha respondido en «Tirada larga»');
    expect(notificationText(t, item({ actor: null, type: 'friend_request', data: {} }), 'es')).toBe(
      'Alguien te ha enviado una solicitud de amistad'
    );
    expect(notificationText(t, item({ type: 'group_role_changed', actor: null, data: SAMPLE_DATA.group_role_changed }), 'es')).toBe(
      'Ahora eres admin de «Trail Madrid»'
    );
    expect(notificationText(translator('en'), item({ type: 'meetup_updated', data: SAMPLE_DATA.meetup_updated }), 'en')).toBe(
      '“Tirada larga” has changed: date and time and meeting point'
    );
  });

  it('pluralises collapsed rows with count - 1 others', () => {
    const joined = (count: number | undefined, locale: 'es' | 'en' = 'es', status = 'going') =>
      notificationText(
        translator(locale),
        item({ type: 'meetup_participant_joined', data: { ...MEETUP, status, ...(count ? { count } : {}) } }),
        locale
      );
    expect(joined(undefined)).toBe('Ana García se ha apuntado a «Tirada larga»');
    expect(joined(2)).toBe('Ana García y 1 persona más se han apuntado a «Tirada larga»');
    expect(joined(5)).toBe('Ana García y 4 personas más se han apuntado a «Tirada larga»');
    expect(joined(2, 'en')).toBe('Ana García and 1 other person signed up for “Tirada larga”');
    expect(joined(3, 'en', 'waitlisted')).toBe('Ana García and 2 other people are on the waitlist for “Tirada larga”');
    expect(othersCount({ count: 1 })).toBe(0);
    expect(othersCount({ count: 'x' })).toBe(0);
  });

  it('explains series cancellations and cancellations without a reason', () => {
    const t = translator('es');
    const cancelled = (data: Record<string, unknown>) =>
      notificationText(t, item({ type: 'meetup_cancelled', actor: null, data: { ...MEETUP, ...data } }), 'es');
    expect(cancelled({ reasonCode: 'series_changed', seriesId: 's1' })).toMatch(/serie ha cambiado/);
    expect(cancelled({ reasonCode: 'series_ended', seriesId: 's1' })).toMatch(/serie ha terminado/);
    expect(cancelled({ reason: 'Lluvia' })).toBe('«Tirada larga» se ha cancelado: Lluvia');
    expect(cancelled({ reason: null })).toBe('«Tirada larga» se ha cancelado');
  });

  it('renders reminders with the window, weekday and time in the meetup zone', () => {
    const reminder = (window: string, locale: 'es' | 'en' | 'fr' = 'es') =>
      notificationText(
        translator(locale),
        item({ type: 'meetup_reminder', actor: null, data: { ...MEETUP, window, timezone: 'Europe/Madrid' } }),
        locale
      );
    // 2026-12-05T08:00Z = Saturday 09:00 in Madrid.
    expect(reminder('24h')).toBe('Recordatorio: «Tirada larga» es el sábado a las 09:00');
    expect(reminder('2h')).toBe('«Tirada larga» empieza en menos de 2 horas, a las 09:00');
    expect(reminder('24h', 'en')).toBe('Reminder: “Tirada larga” is on Saturday at 09:00');
    expect(reminder('2h', 'fr')).toBe('« Tirada larga » commence dans moins de 2 heures, à 09:00');
    expect(reminderWhen('nope', 'Europe/Madrid', 'es')).toEqual({ day: '—', time: '—' });
    expect(reminderWhen(MEETUP.startsAt, 'Not/AZone', 'es').time).toMatch(/^\d{2}:\d{2}$/);
  });

  it('counts collapsed chat messages per conversation', () => {
    const t = translator('es');
    const msg = (type: 'message' | 'group_message' | 'meetup_message', count?: number) =>
      notificationText(t, item({ type, data: { ...SAMPLE_DATA[type], ...(count ? { count } : {}) } }), 'es');
    expect(msg('message')).toBe('Ana García te ha enviado un mensaje');
    expect(msg('message', 3)).toBe('Ana García te ha enviado 3 mensajes');
    expect(msg('group_message')).toBe('Ana García ha escrito en «Trail Madrid»');
    expect(msg('group_message', 4)).toBe('4 mensajes nuevos en «Trail Madrid»');
    expect(msg('meetup_message', 2)).toBe('2 mensajes nuevos en el chat de «Tirada larga»');
    expect(messageCount({ count: 'x' })).toBe(1);
  });

  it('labels every type and visible category in the settings', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const prefs = MESSAGES[locale].notifications.preferences as { types: Record<string, string>; categories: Record<string, string> };
      for (const type of NOTIFICATION_TYPES) expect(prefs.types[type], `${locale} ${type}`).toBeTruthy();
      for (const c of NOTIFICATION_CATEGORIES) expect(prefs.categories[c.id], `${locale} ${c.id}`).toBeTruthy();
    }
  });
});

describe('notification helpers', () => {
  it('prefixes the locale on locale-less paths and drops foreign URLs', () => {
    expect(notificationHref('/private/meetups/m1', 'es')).toBe('/es/private/meetups/m1');
    expect(notificationHref('/private/contacts?tab=requests', 'fr')).toBe('/fr/private/contacts?tab=requests');
    expect(notificationHref('/en/private/groups/x', 'es')).toBe('/en/private/groups/x');
    expect(notificationHref('https://evil.example/x', 'es')).toBeNull();
    expect(notificationHref('//evil.example/x', 'es')).toBeNull();
    expect(notificationHref(null, 'es')).toBeNull();
  });

  it('groups by Today / This week / Earlier in the viewer’s zone', () => {
    // 23:30Z on the 26th is already 00:30 on the 27th in Madrid.
    expect(notificationSection('2026-11-26T23:30:00.000Z', ZONE, NOW)).toBe('today');
    expect(notificationSection('2026-11-26T23:30:00.000Z', 'UTC', NOW)).toBe('week');
    expect(notificationSection('2026-11-26T22:30:00.000Z', ZONE, NOW)).toBe('week');
    expect(notificationSection('2026-11-21T12:00:00.000Z', ZONE, NOW)).toBe('week');
    expect(notificationSection('2026-11-20T12:00:00.000Z', ZONE, NOW)).toBe('earlier');

    const groups = groupNotifications(
      [
        item({ id: 'a', createdAt: '2026-11-27T09:00:00.000Z' }),
        item({ id: 'b', createdAt: '2026-11-26T23:30:00.000Z' }),
        item({ id: 'c', createdAt: '2026-11-25T10:00:00.000Z' }),
        item({ id: 'd', createdAt: '2026-10-01T10:00:00.000Z' }),
      ],
      ZONE,
      NOW
    );
    expect(groups.map((g) => [g.section, g.items.map((i) => i.id)])).toEqual([
      ['today', ['a', 'b']],
      ['week', ['c']],
      ['earlier', ['d']],
    ]);
  });

  it('dedupes collapsed rows and finds the newest createdAt', () => {
    const list = [item({ id: 'a' }), item({ id: 'b', createdAt: '2026-11-27T09:30:00.123Z' }), item({ id: 'a' })];
    expect(dedupeNotifications(list).map((i) => i.id)).toEqual(['a', 'b']);
    expect(newestCreatedAt(list)).toBe('2026-11-27T09:30:00.123Z');
    expect(newestCreatedAt([])).toBeNull();
  });

  it('builds a minimal preferences patch and reads 400 fields', () => {
    const draft = { ...NOTIFICATION_DEFAULTS, friend_request: { ...NOTIFICATION_DEFAULTS.friend_request, push: false } };
    expect(preferencesPatch(NOTIFICATION_DEFAULTS, draft)).toEqual({ friend_request: { push: false } });
    expect(preferencesPatch(NOTIFICATION_DEFAULTS, NOTIFICATION_DEFAULTS)).toEqual({});
    expect(preferencesErrorType({ field: 'meetup_comment.push', code: 'not_boolean' })).toBe('meetup_comment');
    expect(preferencesErrorType({ field: 'body', code: 'invalid_body' })).toBeNull();
    expect(visibleNotificationCategories().map((c) => c.id)).toEqual(['social', 'groups', 'meetups', 'messages']);
  });
});

// ── Components ──────────────────────────────────────────────────────────────────

function BadgeProbe() {
  const { badges } = useShellBadges();
  return <output data-testid="bell-count">{badges.notifications}</output>;
}

const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone={ZONE} now={NOW}>
    <ShellBadgesProvider>
      <BadgeProbe />
      {ui}
    </ShellBadgesProvider>
  </NextIntlClientProvider>
);

const PAGE: NotificationItem[] = [
  item({ id: 'n1', createdAt: '2026-11-27T09:00:00.123Z' }),
  item({
    id: 'n2',
    type: 'friend_accepted',
    data: {},
    actionUrl: '/private/users/u-ana',
    isRead: true,
    readAt: '2026-11-26T10:00:00.000Z',
    createdAt: '2026-11-20T09:00:00.000Z',
  }),
];

type Handler = (init: (RequestInit & { json?: unknown }) | undefined) => ApiResult<unknown>;

/** Routes privateApi by "METHOD path" (path without query for GET lists). */
function routeApi(routes: Record<string, Handler>) {
  api.mockImplementation((async (path: string, init?: RequestInit & { json?: unknown }) => {
    const method = init?.method ?? 'GET';
    const key = `${method} ${path.split('?')[0]}`;
    const handler = routes[key];
    if (!handler) throw new Error(`unexpected ${key}`);
    return handler(init);
  }) as typeof privateApi);
}

const listRoutes = (unreadCount = 4): Record<string, Handler> => ({
  'GET /api/private/notifications': () => ok<CursorPage<NotificationItem>>({ items: PAGE, nextCursor: null }),
  'GET /api/private/notifications/unread-count': () => ok({ count: unreadCount }),
});

const calls = (method: string, path: string) =>
  api.mock.calls.filter(([p, init]) => p === path && ((init as RequestInit | undefined)?.method ?? 'GET') === method);

describe('NotificationsView', () => {
  it('lists the rows grouped by section, with unread dot and translated text', async () => {
    routeApi(listRoutes());
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    expect(await screen.findByText('Ana García te ha respondido en «Tirada larga»')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Antes' })).toBeInTheDocument();
    expect(screen.getAllByTestId('unread-dot')).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId('bell-count')).toHaveTextContent('4'));
  });

  it('sends unreadOnly with the Unread filter and shows its empty state', async () => {
    nav.search = 'filter=unread';
    routeApi({
      ...listRoutes(0),
      'GET /api/private/notifications': () => ok<CursorPage<NotificationItem>>({ items: [], nextCursor: null }),
    });
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    expect(await screen.findByRole('heading', { name: 'Estás al día' })).toBeInTheDocument();
    expect(String(api.mock.calls.find(([p]) => String(p).startsWith('/api/private/notifications?'))?.[0])).toContain(
      'unreadOnly=true'
    );
  });

  it('tapping a row marks it read and navigates with the locale prefix', async () => {
    routeApi({
      ...listRoutes(),
      'PATCH /api/private/notifications/n1': () =>
        ok({ id: 'n1', isRead: true, readAt: '2026-11-27T10:00:00.000Z', unreadCount: 3 }),
    });
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    fireEvent.click(await screen.findByText('Ana García te ha respondido en «Tirada larga»'));
    expect(nav.push).toHaveBeenCalledWith('/es/private/meetups/m1#comments');
    await waitFor(() => expect(screen.getByTestId('bell-count')).toHaveTextContent('3'));
    expect(calls('PATCH', '/api/private/notifications/n1')[0]?.[1]).toMatchObject({ json: { read: true } });
    expect(screen.queryByTestId('unread-dot')).not.toBeInTheDocument();
  });

  it('does not PATCH again when opening an already read row', async () => {
    routeApi(listRoutes());
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    fireEvent.click(await screen.findByText('Ana García ha aceptado tu solicitud de amistad'));
    expect(nav.push).toHaveBeenCalledWith('/es/private/users/u-ana');
    expect(calls('PATCH', '/api/private/notifications/n2')).toHaveLength(0);
  });

  it('marks all read with before = newest loaded createdAt', async () => {
    routeApi({
      ...listRoutes(),
      'POST /api/private/notifications/read-all': () => ok({ updated: 1, unreadCount: 2 }),
    });
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    await screen.findAllByTestId('notification-row');
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todo leído' }));
    await waitFor(() => expect(screen.getByTestId('bell-count')).toHaveTextContent('2'));
    expect(calls('POST', '/api/private/notifications/read-all')[0]?.[1]).toMatchObject({
      json: { before: '2026-11-27T09:00:00.123Z' },
    });
    expect(screen.queryByTestId('unread-dot')).not.toBeInTheDocument();
    expect(toasts.success).toHaveBeenCalledWith('Todo marcado como leído');
  });

  it('rolls back mark all read on error', async () => {
    routeApi({ ...listRoutes(), 'POST /api/private/notifications/read-all': () => fail(500) });
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    await screen.findAllByTestId('notification-row');
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todo leído' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(es.notifications.errors.readAll));
    expect(screen.getAllByTestId('unread-dot')).toHaveLength(1);
  });

  it('deletes optimistically and rolls back with a toast on error', async () => {
    let resolve: (value: ApiResult<unknown>) => void = () => {};
    routeApi({
      ...listRoutes(),
      'DELETE /api/private/notifications/n1': () => fail(500),
    });
    // Hold the DELETE to see the optimistic state first.
    const base = api.getMockImplementation()!;
    api.mockImplementation(((path: string, init?: RequestInit) =>
      init?.method === 'DELETE' ? new Promise<ApiResult<unknown>>((r) => (resolve = r)) : base(path as never, init)) as typeof privateApi);

    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    const rows = await screen.findAllByTestId('notification-row');
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Borrar' }));
    expect(screen.getAllByTestId('notification-row')).toHaveLength(1);
    await act(async () => resolve(fail(500)));
    expect(screen.getAllByTestId('notification-row')).toHaveLength(2);
    expect(screen.getByText('Ana García te ha respondido en «Tirada larga»')).toBeInTheDocument();
    expect(toasts.error).toHaveBeenCalledWith(es.notifications.errors.delete);
  });

  it('marks a row unread and updates the bell from unreadCount', async () => {
    routeApi({
      ...listRoutes(),
      'PATCH /api/private/notifications/n2': () => ok({ id: 'n2', isRead: false, readAt: null, unreadCount: 9 }),
    });
    render(wrap(<NotificationsView now={NOW} timeZone={ZONE} />));
    const rows = await screen.findAllByTestId('notification-row');
    fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Marcar como no leída' }));
    await waitFor(() => expect(screen.getByTestId('bell-count')).toHaveTextContent('9'));
    expect(calls('PATCH', '/api/private/notifications/n2')[0]?.[1]).toMatchObject({ json: { read: false } });
    expect(screen.getAllByTestId('unread-dot')).toHaveLength(2);
  });
});

describe('NotificationBadgeSync', () => {
  it('reads unread-count on mount and on window focus', async () => {
    let count = 2;
    routeApi({ 'GET /api/private/notifications/unread-count': () => ok({ count }) });
    render(wrap(<NotificationBadgeSync />));
    await waitFor(() => expect(screen.getByTestId('bell-count')).toHaveTextContent('2'));
    count = 7;
    await act(async () => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(screen.getByTestId('bell-count')).toHaveTextContent('7'));
  });
});

describe('NotificationPreferencesForm', () => {
  it('shows every category (messages included) and sends only the toggled channel', async () => {
    routeApi({
      'GET /api/private/notification-preferences': () => ok(NOTIFICATION_DEFAULTS),
      'PATCH /api/private/notification-preferences': (init) => {
        const body = init?.json as Record<string, Record<string, boolean>>;
        return ok({ ...NOTIFICATION_DEFAULTS, friend_request: { ...NOTIFICATION_DEFAULTS.friend_request, ...body.friend_request } });
      },
    });
    render(wrap(<NotificationPreferencesForm />));
    expect(await screen.findByRole('heading', { name: 'Contactos' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Citas' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Mensajes' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'En la app: Mensajes privados' })).toBeChecked();
    expect(screen.queryByText(/^Email$/)).not.toBeInTheDocument();

    const push = screen.getByRole('switch', { name: 'Push: Solicitudes de amistad' });
    expect(push).toBeChecked();
    fireEvent.click(push);
    expect(push).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Preferencias guardadas'));
    expect(calls('PATCH', '/api/private/notification-preferences')[0]?.[1]).toMatchObject({
      json: { friend_request: { push: false } },
    });
  });

  it('maps a 400 field error to its row', async () => {
    routeApi({
      'GET /api/private/notification-preferences': () => ok(NOTIFICATION_DEFAULTS),
      'PATCH /api/private/notification-preferences': () => fail(400, { field: 'meetup_comment.inApp', code: 'not_boolean' }),
    });
    render(wrap(<NotificationPreferencesForm />));
    fireEvent.click(await screen.findByRole('switch', { name: 'En la app: Comentarios en tus citas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisa esta opción.');
    expect(screen.getByRole('switch', { name: 'En la app: Comentarios en tus citas' })).toHaveAttribute('aria-invalid', 'true');
    expect(toasts.error).not.toHaveBeenCalled();
  });
});
