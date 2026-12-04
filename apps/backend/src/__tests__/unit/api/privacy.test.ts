import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DELETE_ACCOUNT_CONFIRMATION,
  DELETED_USER_NAME,
  ORGANIZER_DELETED_CANCELLATION_REASON,
  type AccountExport,
} from '@rutamigo/config';
import { query, withTransaction } from '@/lib/db';
import { GET as GET_PRIVACY, PATCH as PATCH_PRIVACY } from '@/app/api/private/me/privacy/route';
import { GET as EXPORT } from '@/app/api/private/me/export/route';
import { DELETE as DELETE_ME } from '@/app/api/private/me/route';
import { postMeetupSystemMessage, syncGroupChatMembers, syncMeetupChatMembers } from '@/lib/chat-membership';
import { deleteLocalImagesQuietly } from '@/lib/local-images';
import { notifyMeetup, notifyPromoted } from '@/lib/meetup-notify';
import { authHeaders, fakeDb, makeRequest, noParams, OTHER_USER_ID, THIRD_USER_ID, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));
vi.mock('@/lib/chat-membership', () => ({
  postMeetupSystemMessage: vi.fn(),
  syncGroupChatMembers: vi.fn(),
  syncMeetupChatMembers: vi.fn(),
}));
vi.mock('@/lib/meetup-notify', () => ({ notifyMeetup: vi.fn(), notifyPromoted: vi.fn() }));
vi.mock('@/lib/local-images', () => ({ deleteLocalImagesQuietly: vi.fn() }));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

const MEETUP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEETUP_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GROUP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const day = new Date('2026-11-01T10:00:00Z');
const later = new Date('2026-12-20T09:00:00Z');

const privacyRow = {
  profile_visibility: 'public',
  show_in_people: true,
  activity_visibility: 'public',
  friend_requests_from: 'everyone',
};

type Handler = (sql: string, params: unknown[]) => { rows?: unknown[]; rowCount?: number } | undefined;

/** The real withAuth runs: `SELECT is_active` answers "active" unless `account` says otherwise. */
function database(handler: Handler, account: 'active' | 'deleted' = 'active') {
  const wrapped: Handler = (sql, params) => {
    if (sql.startsWith('SELECT is_active FROM profiles')) {
      return { rows: [{ is_active: account === 'active' }] };
    }
    if (sql.startsWith('SELECT deleted_at IS NOT NULL AS deleted')) return { rows: [{ deleted: account === 'deleted' }] };
    return handler(sql, params);
  };
  mockedQuery.mockImplementation(fakeDb(wrapped));
  client.query.mockImplementation(fakeDb(wrapped));
}

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
  database(() => undefined);
});

describe('auth', () => {
  it('every handler answers 401 without a token and 403 account_deleted for a deleted account', async () => {
    const calls = () => [
      GET_PRIVACY(req('/api/private/me/privacy', 'GET', undefined, false), noParams),
      PATCH_PRIVACY(req('/api/private/me/privacy', 'PATCH', { showInPeople: false }, false), noParams),
      EXPORT(req('/api/private/me/export', 'GET', undefined, false), noParams),
      DELETE_ME(req('/api/private/me', 'DELETE', { confirm: 'DELETE' }, false), noParams),
    ];
    expect((await Promise.all(calls())).map((r) => r.status)).toEqual([401, 401, 401, 401]);

    database(() => undefined, 'deleted');
    const responses = await Promise.all([
      GET_PRIVACY(req('/api/private/me/privacy'), noParams),
      EXPORT(req('/api/private/me/export'), noParams),
      DELETE_ME(req('/api/private/me', 'DELETE', { confirm: 'DELETE' }), noParams),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect((await res.json()).details).toEqual({ reason: 'account_deleted' });
    }
    expect(mockedTransaction).not.toHaveBeenCalled();
  });
});

describe('GET /api/private/me/privacy', () => {
  it('returns the four settings', async () => {
    database((sql) => (sql.startsWith('SELECT profile_visibility') ? { rows: [privacyRow] } : undefined));
    const res = await GET_PRIVACY(req('/api/private/me/privacy'), noParams);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { profileVisibility: 'public', showInPeople: true, activityVisibility: 'public', friendRequestsFrom: 'everyone' },
    });
    expect(callsWith('SELECT profile_visibility')[0][1]).toEqual([USER_ID]);
  });

  it('answers 403 no_profile before the onboarding and 500 without internals', async () => {
    let res = await GET_PRIVACY(req('/api/private/me/privacy'), noParams);
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });

    database((sql) => {
      if (sql.startsWith('SELECT profile_visibility')) throw new Error('relation "profiles" does not exist');
      return undefined;
    });
    res = await GET_PRIVACY(req('/api/private/me/privacy'), noParams);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Internal server error' });
  });
});

describe('PATCH /api/private/me/privacy', () => {
  const patch = (body: unknown) => PATCH_PRIVACY(req('/api/private/me/privacy', 'PATCH', body), noParams);

  it('updates only the fields sent, as parameters, and returns the full settings', async () => {
    database((sql) =>
      sql.startsWith('UPDATE profiles SET')
        ? { rows: [{ ...privacyRow, profile_visibility: 'friends', friend_requests_from: 'shared_groups' }] }
        : undefined
    );
    const res = await patch({ profileVisibility: 'friends', friendRequestsFrom: 'shared_groups' });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      profileVisibility: 'friends',
      showInPeople: true,
      activityVisibility: 'public',
      friendRequestsFrom: 'shared_groups',
    });
    const [sql, params] = callsWith('RETURNING profile_visibility')[0];
    expect(sql).toContain('profile_visibility = $2, friend_requests_from = $3 WHERE user_id = $1');
    expect(sql).not.toContain('friends');
    expect(params).toEqual([USER_ID, 'friends', 'shared_groups']);
  });

  it('accepts every valid value', async () => {
    database((sql) => (sql.startsWith('UPDATE profiles SET') ? { rows: [privacyRow] } : undefined));
    for (const body of [
      { profileVisibility: 'public' },
      { showInPeople: false },
      { activityVisibility: 'private' },
      { activityVisibility: 'friends' },
      { friendRequestsFrom: 'nobody' },
    ]) {
      expect((await patch(body)).status).toBe(200);
    }
  });

  it.each([
    [{ profileVisibility: 'private' }, 'profileVisibility', 'invalid'],
    [{ showInPeople: 'no' }, 'showInPeople', 'invalid'],
    [{ activityVisibility: 'everyone' }, 'activityVisibility', 'invalid'],
    [{ friendRequestsFrom: 'friends' }, 'friendRequestsFrom', 'invalid'],
    [{ friendRequestsFrom: null }, 'friendRequestsFrom', 'invalid'],
    [{ isAdmin: true }, 'isAdmin', 'unknown_field'],
    [{}, 'body', 'empty'],
  ])('400 for %o → { field: %s, code: %s }', async (body, field, code) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Invalid privacy settings', details: { field, code } });
    expect(callsWith('RETURNING profile_visibility')).toHaveLength(0);
  });

  it('400 for a body that is not a JSON object, 403 no_profile without a profile', async () => {
    for (const body of ['nope', '[1]']) {
      const res = await patch(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('Invalid JSON body');
    }
    const res = await patch({ showInPeople: false });
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });
  });
});

describe('GET /api/private/me/export', () => {
  const profile = {
    user_id: USER_ID,
    email: 'ana@example.com',
    name: 'Ana',
    bio: 'Corro por Vigo',
    avatar_path_base: 'avatars/abc',
    date_of_birth: '1990-04-02',
    sex: 'female',
    locale: 'es',
    municipality_id: '36057',
    municipality_name: 'Vigo',
    province_name: 'Pontevedra',
    notification_preferences: { message: { push: false } },
    accepted_terms_at: day,
    last_login_at: day,
    created_at: day,
    ...privacyRow,
    activity_visibility: 'friends',
  };
  const answers: Record<string, unknown[]> = {
    'export:sports': [
      { sport: 'trail', level: 'advanced', discipline_slugs: ['mountain'], pace_sec_per_km: 360, attributes: null, is_primary: true },
    ],
    'export:friends': [{ user_id: OTHER_USER_ID, name: 'Luis', created_at: day }],
    'export:friend-requests': [
      { id: 'r1', direction: 'sent', other_id: THIRD_USER_ID, other_name: 'Marta', status: 'pending', created_at: day, responded_at: null },
    ],
    'export:blocks': [{ user_id: THIRD_USER_ID, name: 'Marta', created_at: day }],
    'export:groups': [{ group_id: GROUP_ID, slug: 'trail-vigo', name: 'Trail Vigo', role: 'member', status: 'active', joined_at: day }],
    'export:meetups-organised': [
      { id: MEETUP_A, slug: 'a', title: 'Tirada larga', sport: 'running', starts_at: later, status: 'scheduled', created_at: day },
    ],
    'export:meetups-attended': [
      {
        id: MEETUP_B,
        slug: 'b',
        title: 'Galiñeiro',
        sport: 'trail',
        starts_at: day,
        meetup_status: 'finished',
        status: 'signed_up',
        attendance_status: 'completed',
        joined_at: day,
      },
    ],
    'export:routes': [{ id: 'route1', slug: 'ruta', title: 'Ruta', distance_km: '12.50', created_at: day }],
    'export:messages': [
      {
        id: '42',
        conversation_id: 'conv1',
        kind: 'dm',
        body: 'Hola',
        image_path_base: null,
        created_at: day,
        edited_at: null,
        deleted_at: null,
      },
    ],
    'export:comments': [{ id: 'c1', meetup_id: MEETUP_B, content: '¡Gran salida!', created_at: day, updated_at: day }],
  };

  const withData = () =>
    database((sql) => {
      if (sql.includes('/* export:profile */')) return { rows: [profile] };
      const tag = Object.keys(answers).find((t) => sql.includes(`/* ${t} */`));
      return tag ? { rows: answers[tag] } : undefined;
    });

  it('downloads every section as a JSON attachment named by date', async () => {
    withData();
    const res = await EXPORT(req('/api/private/me/export'), noParams);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="rutamigo-export-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const data = (await res.json()) as AccountExport;
    expect(data).not.toHaveProperty('success'); // a file, not the envelope
    expect(data.exportVersion).toBe(1);
    expect(data.profile).toEqual({
      userId: USER_ID,
      email: 'ana@example.com',
      name: 'Ana',
      bio: 'Corro por Vigo',
      avatarPathBase: 'avatars/abc',
      dateOfBirth: '1990-04-02',
      sex: 'female',
      locale: 'es',
      municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
      acceptedTermsAt: day.toISOString(),
      lastLoginAt: day.toISOString(),
      createdAt: day.toISOString(),
    });
    expect(data.privacy).toEqual({
      profileVisibility: 'public',
      showInPeople: true,
      activityVisibility: 'friends',
      friendRequestsFrom: 'everyone',
    });
    expect(data.notificationPreferences).toEqual({ message: { push: false } });
    expect(data.sports).toEqual([
      { sport: 'trail', level: 'advanced', disciplines: ['mountain'], paceSecPerKm: 360, attributes: {}, isPrimary: true },
    ]);
    expect(data.friends).toEqual([{ userId: OTHER_USER_ID, name: 'Luis', since: day.toISOString() }]);
    expect(data.friendRequests[0]).toMatchObject({ direction: 'sent', otherUserId: THIRD_USER_ID, otherName: 'Marta' });
    expect(data.blockedUsers).toEqual([{ userId: THIRD_USER_ID, name: 'Marta', blockedAt: day.toISOString() }]);
    expect(data.groups[0]).toMatchObject({ groupId: GROUP_ID, role: 'member', status: 'active' });
    expect(data.meetupsOrganized[0]).toMatchObject({ meetupId: MEETUP_A, status: 'scheduled' });
    expect(data.meetupsAttended[0]).toMatchObject({ meetupId: MEETUP_B, attendanceStatus: 'completed', meetupStatus: 'finished' });
    expect(data.routesCreated).toEqual([{ routeId: 'route1', slug: 'ruta', title: 'Ruta', distanceKm: 12.5, createdAt: day.toISOString() }]);
    expect(data.chatMessages[0]).toMatchObject({ id: '42', conversationKind: 'dm', body: 'Hola' });
    expect(data.meetupComments[0]).toMatchObject({ id: 'c1', content: '¡Gran salida!' });

    // Every section is scoped by the token's user id, passed as a parameter.
    const exportCalls = callsWith('/* export:');
    expect(exportCalls).toHaveLength(11);
    for (const [, params] of exportCalls) expect(params).toEqual([USER_ID]);
  });

  it('answers 403 no_profile without a profile and 500 (envelope, no internals) on errors', async () => {
    let res = await EXPORT(req('/api/private/me/export'), noParams);
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });

    database((sql) => {
      if (sql.includes('/* export:profile */')) throw new Error('boom: SELECT secret');
      return undefined;
    });
    res = await EXPORT(req('/api/private/me/export'), noParams);
    expect(res.status).toBe(500);
    expect(res.headers.get('content-disposition')).toBeNull();
    expect(await res.json()).toEqual({ success: false, error: 'Internal server error' });
  });
});

describe('DELETE /api/private/me', () => {
  const del = (body: unknown) => DELETE_ME(req('/api/private/me', 'DELETE', body), noParams);
  const deletedAt = new Date('2026-12-04T10:00:00Z');
  const purgeAfter = new Date('2027-01-03T10:00:00Z');

  interface World {
    profile: { avatar_path_base: string | null; deleted_at: Date | null } | null;
    organised: unknown[];
    attended: unknown[];
    groups: { id: string }[];
    chatImages: { image_path_base: string }[];
    participants: Record<string, string[]>;
    promoted: Record<string, string[]>;
  }
  let world: World;

  const meetupLock = (id: string, createdBy: string, max: number | null = 10) => ({
    id,
    slug: `slug-${id.slice(0, 4)}`,
    title: `Meetup ${id.slice(0, 4)}`,
    starts_at: later,
    created_by: createdBy,
    max_participants: max,
  });

  const useWorld = () =>
    database((sql, params) => {
      if (sql.includes('/* account:lock */')) return { rows: world.profile ? [world.profile] : [] };
      if (sql.includes('/* account:organised-meetups */')) return { rows: world.organised };
      if (sql.includes('/* account:attended-meetups */')) return { rows: world.attended };
      if (sql.includes('/* meetup:participant-ids */')) {
        return { rows: (world.participants[params[0] as string] ?? []).map((user_id) => ({ user_id })) };
      }
      if (sql.includes('/* meetup:counts */')) {
        return { rows: [{ signed_up: '1', waitlisted: '1', guests: '0' }] };
      }
      if (sql.includes('/* meetup:promote */')) {
        return { rows: (world.promoted[params[0] as string] ?? []).map((user_id) => ({ user_id })) };
      }
      if (sql.includes('/* account:lock-groups */')) return { rows: world.groups };
      if (sql.includes('/* account:chat-images */')) return { rows: world.chatImages };
      if (sql.includes('/* account:anonymise */')) return { rows: [{ deleted_at: deletedAt, purge_after: purgeAfter }] };
      return undefined;
    });

  beforeEach(() => {
    world = {
      profile: { avatar_path_base: 'avatars/me', deleted_at: null },
      organised: [],
      attended: [],
      groups: [],
      chatImages: [],
      participants: {},
      promoted: {},
    };
    useWorld();
  });

  it.each<[Record<string, unknown>, string]>([
    [{}, 'missing'],
    [{ confirm: 'delete' }, 'lower case'],
    [{ confirm: 'ELIMINAR' }, 'translated'],
    [{ confirm: ' DELETE ' }, 'padded'],
    [{ confirm: true }, 'not a string'],
  ])('400 confirmation_mismatch when confirm is %o (%s)', async (body) => {
    const res = await del(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: 'Confirmation does not match',
      details: { field: 'confirm', code: 'confirmation_mismatch' },
    });
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('400 without a JSON body', async () => {
    expect((await del('nope')).status).toBe(400);
    expect(mockedTransaction).not.toHaveBeenCalled();
  });

  it('exposes the confirmation phrase as a constant', () => {
    expect(DELETE_ACCOUNT_CONFIRMATION).toBe('DELETE');
  });

  it('404 no_profile before the onboarding, 403 account_deleted if already deleted', async () => {
    world.profile = null;
    let res = await del({ confirm: DELETE_ACCOUNT_CONFIRMATION });
    expect(res.status).toBe(404);
    expect((await res.json()).details).toEqual({ reason: 'no_profile' });

    world.profile = { avatar_path_base: null, deleted_at: deletedAt };
    res = await del({ confirm: DELETE_ACCOUNT_CONFIRMATION });
    expect(res.status).toBe(403);
    expect((await res.json()).details).toEqual({ reason: 'account_deleted' });
    expect(callsWith('/* account:anonymise */')).toHaveLength(0);
  });

  it('anonymises the profile and removes the social graph, devices and memberships in one transaction', async () => {
    world.groups = [{ id: GROUP_ID }];
    world.chatImages = [{ image_path_base: 'chat/img1' }];
    const res = await del({ confirm: DELETE_ACCOUNT_CONFIRMATION });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { deleted: true, deletedAt: deletedAt.toISOString(), purgeAfter: purgeAfter.toISOString() },
    });
    expect(mockedTransaction).toHaveBeenCalledTimes(1);

    const [sql, params] = callsWith('/* account:anonymise */')[0];
    expect(sql).toContain('deleted_at = NOW(), is_active = FALSE');
    expect(sql).toContain('bio = NULL, avatar_path_base = NULL, date_of_birth = NULL');
    expect(sql).toContain('sex = NULL');
    expect(sql).toContain('show_in_people = FALSE');
    expect(params).toEqual([USER_ID, DELETED_USER_NAME, `deleted+${USER_ID}@rutamigo.invalid`, 30]);

    for (const tag of [
      'account:friendships',
      'account:friend-requests',
      'account:push-subscriptions',
      'account:push-outbox',
      'account:inbox',
      'account:leave-groups',
      'account:invitations',
      'account:sports',
      'account:pause-series',
      'account:clear-chat-images',
    ]) {
      const calls = callsWith(`/* ${tag} */`);
      expect(calls, tag).toHaveLength(1);
      expect(calls[0][1], tag).toEqual([USER_ID]);
    }
    expect(callsWith('/* account:lock */')[0][0]).toContain('FOR UPDATE');
    expect(syncGroupChatMembers).toHaveBeenCalledWith(client, GROUP_ID, [USER_ID]);
    expect(callsWith('UPDATE groups SET member_count')[0][1]).toEqual([GROUP_ID]);
    // The avatar and the chat photos go after the commit.
    expect(deleteLocalImagesQuietly).toHaveBeenCalledWith(['chat/img1', 'avatars/me']);
  });

  it('cancels upcoming meetups they organise (reason code, chat message, participants notified)', async () => {
    world.organised = [meetupLock(MEETUP_A, USER_ID)];
    world.participants[MEETUP_A] = [OTHER_USER_ID, THIRD_USER_ID];
    expect((await del({ confirm: DELETE_ACCOUNT_CONFIRMATION })).status).toBe(200);

    const [select, selectParams] = callsWith('/* account:organised-meetups */')[0];
    expect(select).toContain("status = 'scheduled' AND starts_at > NOW()");
    expect(select).toContain('FOR UPDATE');
    expect(selectParams).toEqual([USER_ID]);
    expect(callsWith('/* account:cancel-meetups */')[0][1]).toEqual([
      [MEETUP_A],
      USER_ID,
      ORGANIZER_DELETED_CANCELLATION_REASON,
    ]);
    expect(postMeetupSystemMessage).toHaveBeenCalledWith(client, [MEETUP_A], 'meetup_cancelled', {
      reason: ORGANIZER_DELETED_CANCELLATION_REASON,
      reasonCode: ORGANIZER_DELETED_CANCELLATION_REASON,
    });
    expect(notifyMeetup).toHaveBeenCalledWith(
      [OTHER_USER_ID, THIRD_USER_ID],
      'meetup_cancelled',
      expect.objectContaining({ id: MEETUP_A, organizerId: USER_ID, startsAt: later.toISOString() }),
      { data: { reason: ORGANIZER_DELETED_CANCELLATION_REASON, reasonCode: ORGANIZER_DELETED_CANCELLATION_REASON } }
    );
  });

  it('gives up their upcoming seats with their guests, promoting the waitlist', async () => {
    world.attended = [meetupLock(MEETUP_B, OTHER_USER_ID, 2)];
    world.promoted[MEETUP_B] = [THIRD_USER_ID];
    expect((await del({ confirm: DELETE_ACCOUNT_CONFIRMATION })).status).toBe(200);

    expect(callsWith('/* account:leave-meetups */')[0][1]).toEqual([USER_ID, [MEETUP_B]]);
    expect(callsWith('/* account:leave-guests */')[0][1]).toEqual([USER_ID, [MEETUP_B]]);
    expect(syncMeetupChatMembers).toHaveBeenCalledWith(client, [MEETUP_B], [USER_ID]);
    expect(notifyPromoted).toHaveBeenCalledWith([THIRD_USER_ID], expect.objectContaining({ id: MEETUP_B }));
    expect(notifyMeetup).not.toHaveBeenCalled();
  });

  it('answers 500 without internals and notifies nobody when the transaction fails', async () => {
    world.organised = [meetupLock(MEETUP_A, USER_ID)];
    database((sql) => {
      if (sql.includes('/* account:lock */')) return { rows: [world.profile] };
      if (sql.includes('/* account:organised-meetups */')) return { rows: world.organised };
      if (sql.includes('/* account:anonymise */')) throw new Error('deadlock detected');
      return undefined;
    });
    const res = await del({ confirm: DELETE_ACCOUNT_CONFIRMATION });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Internal server error' });
    expect(notifyMeetup).not.toHaveBeenCalled();
    expect(deleteLocalImagesQuietly).not.toHaveBeenCalled();
  });
});
