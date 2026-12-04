import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { GET as FEED } from '@/app/api/private/feed/route';
import { decodeFeedCursor, encodeFeedCursor } from '@/lib/feed';
import { canSeeActivitySql } from '@/lib/privacy';
import { visibleMeetupSql } from '@/lib/meetups';
import { authHeaders, fakeDb, makeRequest, noParams, OTHER_USER_ID, THIRD_USER_ID, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const getMunicipality = vi.fn();
const municipalitiesNear = vi.fn();
vi.mock('@/lib/municipalities', () => ({
  getMunicipality: (...args: unknown[]) => getMunicipality(...args),
  municipalitiesNear: (...args: unknown[]) => municipalitiesNear(...args),
}));

const mockedQuery = vi.mocked(query);

const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const M2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const G1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const IMG = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const ROUTE = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

interface KeyRow {
  type: string;
  item_key: string;
  ts: Date;
  cursor_k: string;
  meetup_id: string | null;
  actor_id: string | null;
  group_id: string | null;
}

const key = (type: string, itemKey: string, at: string, ids: Partial<KeyRow> = {}): KeyRow => ({
  type,
  item_key: itemKey,
  ts: new Date(at),
  cursor_k: at.includes('.') ? at.replace('Z', '000Z') : at.replace('Z', '.000000Z'),
  meetup_id: null,
  actor_id: null,
  group_id: null,
  ...ids,
});

const meetupRow = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  slug: `m-${id.slice(-1)}`,
  sport: 'trail',
  discipline: 'mountain',
  title: 'Sunday trail',
  starts_at: new Date('2026-12-06T08:00:00Z'),
  timezone: 'Europe/Madrid',
  municipality_id: '36057',
  municipality_name: 'Vigo',
  province_name: 'Pontevedra',
  group_id: G1,
  group_slug: 'trail-vigo',
  group_name: 'Trail Vigo',
  group_active: true,
  level: 'intermediate',
  pace_min_sec_per_km: 300,
  pace_max_sec_per_km: 400,
  distance_km: '15.50',
  elevation_gain_m: 800,
  estimated_minutes: 150,
  visibility: 'public',
  status: 'scheduled',
  max_participants: 12,
  main_image_path_base: null,
  created_by: OTHER_USER_ID,
  organizer_name: 'Ana',
  signed_up_count: '5',
  waitlisted_count: '1',
  guests_count: '2',
  my_status: 'waitlisted',
  series_id: null,
  series_detached: false,
  strava_url: 'https://www.strava.com/clubs/x',
  route_id: ROUTE,
  route_slug: 'monte-alba',
  route_title: 'Monte Alba',
  route_distance_km: '15.20',
  route_elevation_gain_m: 790,
  route_url: 'https://www.wikiloc.com/x',
  friends_going: [{ user_id: OTHER_USER_ID, name: 'Ana', avatar_path_base: 'avatars/ana' }],
  friends_going_count: '4',
  ...overrides,
});

interface State {
  keys: KeyRow[];
  meetups: unknown[];
  photos: unknown[];
  people: unknown[];
  groups: unknown[];
  viewer: { municipality_id: string | null; sports: string[] | null } | null;
  fail: boolean;
}
let state: State;

const handler = (sql: string) => {
  if (state.fail && sql.includes('/* feed:')) throw new Error('syntax error at "secret_column"');
  if (/\/\* feed:(following|nearby|mine) \*\//.test(sql)) return { rows: state.keys };
  if (sql.includes('/* feed:meetups */')) return { rows: state.meetups };
  if (sql.includes('/* feed:photos */')) return { rows: state.photos };
  if (sql.includes('/* feed:people */')) return { rows: state.people };
  if (sql.includes('/* feed:groups */')) return { rows: state.groups };
  if (sql.includes('/* feed:viewer */')) return { rows: state.viewer ? [state.viewer] : [] };
  return undefined;
};

const feedCalls = () => mockedQuery.mock.calls.filter(([sql]) => String(sql).includes('/* feed:')) as [string, unknown[]][];
const call = (tag: string) => feedCalls().find(([sql]) => sql.includes(`/* feed:${tag} */`));

const get = (qs = '', auth = true) =>
  FEED(makeRequest(`/api/private/feed${qs}`, { headers: auth ? authHeaders : {} }), noParams);

const allKeys = () => [
  key('photos', `photos:${M2}`, '2026-12-03T10:00:00.123Z', { meetup_id: M2 }),
  key('group_join', `group_join:${G1}:${OTHER_USER_ID}`, '2026-12-02T10:00:00Z', { actor_id: OTHER_USER_ID, group_id: G1 }),
  key('attended', `attended:${M2}:${THIRD_USER_ID}`, '2026-12-01T12:00:00Z', { meetup_id: M2, actor_id: THIRD_USER_ID }),
  key('meetup', `meetup:${M1}`, '2026-12-01T08:00:00Z', { meetup_id: M1 }),
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  getMunicipality.mockResolvedValue({
    id: '36057', name: 'Vigo', provinceCode: '36', provinceName: 'Pontevedra', latitude: 42.23, longitude: -8.71,
  });
  municipalitiesNear.mockResolvedValue([{ id: '36057' }, { id: '36038' }]);
  state = {
    keys: allKeys(),
    meetups: [meetupRow(M1), meetupRow(M2, { status: 'finished', my_status: 'signed_up', route_id: null })],
    photos: [{ meetup_id: M2, id: IMG, image_path_base: 'meetups/abc', uploaded_by: OTHER_USER_ID, author_name: 'Ana', total: '7' }],
    people: [
      { user_id: OTHER_USER_ID, name: 'Ana', avatar_path_base: 'avatars/ana' },
      { user_id: THIRD_USER_ID, name: 'Bea', avatar_path_base: null },
    ],
    groups: [{ id: G1, slug: 'trail-vigo', name: 'Trail Vigo', visibility: 'public', main_image_path_base: null, member_count: '42' }],
    viewer: { municipality_id: '36057', sports: ['trail', 'running'] },
    fail: false,
  };
  mockedQuery.mockImplementation(fakeDb(handler));
});

describe('GET /api/private/feed', () => {
  it('answers 401 without a token', async () => {
    const res = await get('', false);
    expect(res.status).toBe(401);
    expect(feedCalls()).toHaveLength(0);
  });

  it.each([
    ['?tab=friends', 'tab'],
    ['?limit=0', 'limit'],
    ['?limit=51', 'limit'],
    ['?limit=abc', 'limit'],
    ['?limit=-1', 'limit'],
    ['?cursor=not%20base64!', 'cursor'],
    [`?cursor=${Buffer.from('{"k":"yesterday","id":"meetup:x"}').toString('base64url')}`, 'cursor'],
    [`?cursor=${Buffer.from(`{"k":"2026-12-01T00:00:00Z","id":"meetup:${M1}' OR 1=1"}`).toString('base64url')}`, 'cursor'],
  ])('answers 400 for %s', async (qs, field) => {
    const res = await get(qs);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field });
    expect(feedCalls()).toHaveLength(0);
  });

  it('following (default): every item type, hydrated, in the order of the keys', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.nextCursor).toBeNull();
    expect(data.items.map((i: { type: string; id: string }) => [i.type, i.id])).toEqual([
      ['photos', `photos:${M2}`],
      ['group_join', `group_join:${G1}:${OTHER_USER_ID}`],
      ['attended', `attended:${M2}:${THIRD_USER_ID}`],
      ['meetup', `meetup:${M1}`],
    ]);
    const [photos, join, attended, meetup] = data.items;
    expect(photos.ts).toBe('2026-12-03T10:00:00.123Z');
    expect(photos.photos).toEqual([{ id: IMG, pathBase: 'meetups/abc', authorId: OTHER_USER_ID, authorName: 'Ana' }]);
    expect(photos.photoCount).toBe(7);
    expect(photos.meetup.id).toBe(M2);
    expect(join.friend).toEqual({ userId: OTHER_USER_ID, name: 'Ana', avatarPathBase: 'avatars/ana' });
    expect(join.group).toEqual({
      id: G1, slug: 'trail-vigo', name: 'Trail Vigo', visibility: 'public', mainImagePathBase: null, memberCount: 42,
    });
    expect(attended.friend.userId).toBe(THIRD_USER_ID);
    expect(attended.meetup.viewerStatus).toBe('going');
    expect(attended.meetup.route).toBeNull();
    expect(meetup.meetup).toMatchObject({
      id: M1,
      sport: 'trail',
      discipline: 'mountain',
      level: 'intermediate',
      startsAt: '2026-12-06T08:00:00.000Z',
      municipality: { id: '36057', name: 'Vigo', provinceName: 'Pontevedra' },
      group: { id: G1, slug: 'trail-vigo', name: 'Trail Vigo' },
      goingCount: 7,
      capacity: 12,
      viewerStatus: 'waitlist',
      stravaUrl: 'https://www.strava.com/clubs/x',
      route: { id: ROUTE, slug: 'monte-alba', title: 'Monte Alba', distanceKm: 15.2, elevationGainM: 790, url: 'https://www.wikiloc.com/x' },
      friendsGoing: [{ userId: OTHER_USER_ID, name: 'Ana', avatarPathBase: 'avatars/ana' }],
      friendsGoingCount: 4,
    });
  });

  it('following: parameters and privacy conditions in SQL', async () => {
    await get('?tab=following');
    const [sql, params] = call('following')!;
    expect(params[0]).toBe(USER_ID);
    expect(typeof params[2]).toBe('string'); // lookback start
    expect(Date.parse(params[1] as string) - Date.parse(params[2] as string)).toBe(60 * 86_400_000);
    expect(params.slice(3)).toEqual([null, null, 21]);
    expect(sql).not.toContain(USER_ID);
    // friends only through the shared activity rule (active, not deleted, no block, visibility)
    expect(sql).toContain(canSeeActivitySql('$1', 'fp'));
    // every meetup-based item passes the usual meetup visibility (blocks with the organiser too)
    expect(sql.split(visibleMeetupSql('$1')).length - 1).toBe(3);
    // photo authors: active, not deleted, not blocked
    expect(sql).toContain('ip.deleted_at IS NULL');
    expect(sql).toContain('blocked_users');
    expect(sql).toContain("ap.attendance_status <> 'no_show'");
    expect(sql).toContain('ORDER BY f.ts DESC, f.item_key DESC');
    // hydration: friends going also pass the activity rule
    expect(call('meetups')?.[0]).toContain(canSeeActivitySql('$1', 'fp'));
    expect(call('meetups')?.[1]).toEqual([USER_ID, [M2, M1], 3]);
    expect(call('photos')?.[1]).toEqual([USER_ID, [M2], 4]);
    expect(call('people')?.[1]).toEqual([[OTHER_USER_ID, THIRD_USER_ID]]);
    expect(call('groups')?.[1]).toEqual([[G1]]);
  });

  it('drops items whose hydration is no longer visible', async () => {
    state.photos = []; // every photo author blocked / gone since the keys were read
    state.people = [{ user_id: OTHER_USER_ID, name: 'Ana', avatar_path_base: null }]; // Bea gone
    state.meetups = [meetupRow(M2, { status: 'finished' })]; // M1 gone
    const { data } = await (await get()).json();
    expect(data.items.map((i: { type: string }) => i.type)).toEqual(['group_join']);
  });

  it('paginates with an opaque cursor on (ts, item key)', async () => {
    const res = await get('?limit=2');
    const { data } = await res.json();
    expect(data.items).toHaveLength(2);
    expect(call('following')?.[1][5]).toBe(3);
    const cursor = decodeFeedCursor(data.nextCursor);
    expect(cursor).toEqual({ k: '2026-12-02T10:00:00.000000Z', id: `group_join:${G1}:${OTHER_USER_ID}` });

    mockedQuery.mockClear();
    state.keys = allKeys().slice(2);
    const next = await (await get(`?limit=2&cursor=${data.nextCursor}`)).json();
    expect(call('following')?.[1].slice(3)).toEqual([cursor!.k, cursor!.id, 3]);
    expect(next.data.items.map((i: { id: string }) => i.id)).toEqual([`attended:${M2}:${THIRD_USER_ID}`, `meetup:${M1}`]);
    expect(next.data.nextCursor).toBeNull();
  });

  it('nearby: public meetups around my town, of my sports', async () => {
    state.keys = [key('meetup', `meetup:${M1}`, '2026-12-01T08:00:00Z', { meetup_id: M1 })];
    const res = await get('?tab=nearby');
    expect(res.status).toBe(200);
    expect((await res.json()).data.items).toHaveLength(1);
    expect(call('viewer')?.[1]).toEqual([USER_ID]);
    expect(getMunicipality).toHaveBeenCalledWith('36057');
    expect(municipalitiesNear).toHaveBeenCalledWith(expect.objectContaining({ id: '36057' }), 30, 500);
    const [sql, params] = call('nearby')!;
    expect(params.slice(6)).toEqual(['36', ['36057', '36038'], ['trail', 'running']]);
    expect(sql).toContain("m.visibility = 'public'");
    expect(sql).toContain('mmun.province_code = $7');
    expect(sql).not.toContain('vis_friends');
  });

  it('nearby: any sport when I have none, empty without a town', async () => {
    state.viewer = { municipality_id: '36057', sports: null };
    await get('?tab=nearby');
    expect(call('nearby')?.[1][8]).toBeNull();

    mockedQuery.mockClear();
    state.viewer = { municipality_id: null, sports: ['trail'] };
    const res = await get('?tab=nearby');
    expect((await res.json()).data).toEqual({ items: [], nextCursor: null });
    expect(call('nearby')).toBeUndefined();
  });

  it('mine: my meetups and their photos, without lookback', async () => {
    state.keys = [
      key('photos', `photos:${M2}`, '2026-12-03T10:00:00Z', { meetup_id: M2 }),
      key('meetup', `meetup:${M2}`, '2026-12-01T12:00:00Z', { meetup_id: M2 }),
    ];
    const { data } = await (await get('?tab=mine')).json();
    expect(data.items.map((i: { id: string }) => i.id)).toEqual([`photos:${M2}`, `meetup:${M2}`]);
    const [sql, params] = call('mine')!;
    expect(params[2]).toBeNull();
    expect(params).toHaveLength(6);
    expect(sql).toContain('m.created_by = $1::uuid OR mine.user_id IS NOT NULL');
    expect(sql).not.toContain('vis_friends');
    expect(sql).not.toContain('group_join');
  });

  it('answers 500 without leaking internals', async () => {
    state.fail = true;
    const res = await get();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('secret_column');
  });
});

describe('feed cursor', () => {
  it('round-trips and rejects tampering', () => {
    const c = { k: '2026-12-01T08:00:00.123456Z', id: `attended:${M1}:${OTHER_USER_ID}` };
    expect(decodeFeedCursor(encodeFeedCursor(c))).toEqual(c);
    expect(decodeFeedCursor(encodeFeedCursor({ ...c, id: 'meetup:1' }))).toBeNull();
    expect(decodeFeedCursor(encodeFeedCursor({ ...c, id: `other:${M1}` }))).toBeNull();
    expect(decodeFeedCursor(encodeFeedCursor({ ...c, k: '2026-13-45' }))).toBeNull();
    expect(decodeFeedCursor(Buffer.from('[1]').toString('base64url'))).toBeNull();
    expect(decodeFeedCursor('')).toBeNull();
  });
});
