import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as importGroups } from '@/app/api/webadmin/groups/import/route';
import { POST as importRoutes } from '@/app/api/webadmin/routes/import/route';
import { POST as importUsers } from '@/app/api/webadmin/users/import/route';
import { createGroupInTx } from '@/lib/admin-groups';
import { query } from '@/lib/db';
import { swapGroupMainImage } from '@/lib/entity-images';
import { analyseGpx, buildGpx } from '@/lib/gpx';
import { downloadImage } from '@/lib/import-common';
import { processAndSaveImage } from '@/lib/local-images';
import { getMunicipality } from '@/lib/municipalities';
import { createProfile } from '@/lib/profile';
import { insertRouteImages } from '@/lib/route-images';
import { createRoute } from '@/lib/route-write';
import { makeRequest, noParams, USER_ID } from '../../helpers';

const { passThrough, supabase } = vi.hoisted(() => ({
  passThrough:
    (handler: (req: unknown, ctx: { params: Record<string, string> }) => unknown) =>
    async (req: unknown, ctx?: { params?: Promise<Record<string, string>> }) =>
      handler(req, { params: (await ctx?.params) ?? {} }),
  supabase: { createUser: vi.fn(), deleteUser: vi.fn(), listUsers: vi.fn() },
}));
vi.mock('@/lib/db', () => {
  const query = vi.fn();
  return { query, withTransaction: vi.fn((fn: (client: unknown) => unknown) => fn({ query })) };
});
vi.mock('@/lib/middleware/withAdmin', () => ({ withAdmin: passThrough }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({ auth: { admin: supabase } }) }));
vi.mock('@/lib/local-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-images')>()),
  processAndSaveImage: vi.fn(),
  deleteLocalImagesQuietly: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/municipalities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/municipalities')>()),
  getMunicipality: vi.fn(),
}));
vi.mock('@/lib/sports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sports')>()),
  activeSportSlugs: vi.fn(async (slugs: string[]) => new Set(slugs)),
}));
vi.mock('@/lib/profile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/profile')>()),
  createProfile: vi.fn(),
}));
vi.mock('@/lib/admin-groups', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin-groups')>()),
  createGroupInTx: vi.fn(),
}));
vi.mock('@/lib/chat-membership', () => ({ syncGroupChatMembers: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/entity-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/entity-images')>()),
  swapGroupMainImage: vi.fn().mockResolvedValue({ found: true, old: null }),
}));
vi.mock('@/lib/route-write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/route-write')>()),
  createRoute: vi.fn(),
}));
vi.mock('@/lib/route-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/route-images')>()),
  insertRouteImages: vi.fn(),
}));

const mockedQuery = vi.mocked(query);
const NEW_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GROUP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PHOTO = { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/1920px-X.jpg', credit: 'Ana · CC BY 4.0 · Wikimedia Commons' };
const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;

let sqls: { sql: string; params: unknown[] }[] = [];
/** Profiles that exist, by email. */
let people: Record<string, string> = {};
let takenSlugs: string[] = [];
let existingRoutes: string[] = [];

function db() {
  mockedQuery.mockImplementation((async (sql: string, params: unknown[] = []) => {
    sqls.push({ sql, params });
    if (sql.includes('import:users-by-email')) {
      return rows((params[0] as string[]).filter((e) => people[e]).map((e) => ({ email: e, user_id: people[e] })));
    }
    if (sql.includes('import:user-exists')) return rows(people[params[0] as string] ? [{}] : []);
    if (sql.includes('import:group-slug')) return rows(takenSlugs.includes(params[0] as string) ? [{}] : []);
    if (sql.includes('import:groups-by-slug')) {
      return rows((params[0] as string[]).filter((s) => takenSlugs.includes(s)).map((slug) => ({ id: GROUP_ID, slug })));
    }
    if (sql.includes('import:route-exists')) return rows(existingRoutes.includes(params[1] as string) ? [{}] : []);
    return rows([]);
  }) as never);
}

const okImage = () =>
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array(64), { status: 200, headers: { 'content-length': '64' } })));

const req = (path: string, body: unknown) => makeRequest(path, { method: 'POST', body, userId: USER_ID });
const postUsers = (body: unknown) => importUsers(req('/api/webadmin/users/import', body), noParams);
const postGroups = (body: unknown) => importGroups(req('/api/webadmin/groups/import', body), noParams);
const postRoutes = (body: unknown) => importRoutes(req('/api/webadmin/routes/import', body), noParams);
const bundle = (items: unknown[], dryRun?: boolean) => ({ version: 1, items, ...(dryRun === undefined ? {} : { dryRun }) });
const items = async (res: Response) => ((await res.json()) as { data: { items: Record<string, unknown>[] } }).data.items;

beforeEach(() => {
  vi.clearAllMocks();
  sqls = [];
  people = {};
  takenSlugs = [];
  existingRoutes = [];
  db();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubEnv('DEMO_IMPORT_ENABLED', 'true');
  vi.stubEnv('DEMO_USER_PASSWORD', 'pre-secret');
  vi.mocked(getMunicipality).mockResolvedValue({ id: '28079' } as never);
  vi.mocked(processAndSaveImage).mockResolvedValue(`groups/${NEW_ID}/img-0123456789abcdef`);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// ── Users ──────────────────────────────────────────────────────────────────────

const user = (email = 'rutaamigojose@yopmail.com', overrides: Record<string, unknown> = {}) => ({
  email,
  name: 'José Martín',
  municipalityId: '28079',
  sports: [{ sport: 'running', level: 'intermediate', disciplines: ['road'], paceSecPerKm: 300 }],
  ...overrides,
});

describe('POST /api/webadmin/users/import', () => {
  it('answers 403 disabled unless DEMO_IMPORT_ENABLED (never in PRO)', async () => {
    vi.stubEnv('DEMO_IMPORT_ENABLED', '');
    const res = await postUsers(bundle([user()]));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ details: { reason: 'disabled' } });
    expect(supabase.createUser).not.toHaveBeenCalled();
  });

  it('answers 403 without the shared password', async () => {
    vi.stubEnv('DEMO_USER_PASSWORD', '');
    expect((await postUsers(bundle([user()]))).status).toBe(403);
  });

  it('refuses a wrong file and unknown keys', async () => {
    expect((await postUsers({ version: 2, items: [user()] })).status).toBe(400);
    expect((await postUsers({ version: 1, items: [] })).status).toBe(400);
    expect((await postUsers({ ...bundle([user()]), extra: 1 })).status).toBe(400);
  });

  it('dry run: valid / exists / invalid rows, nothing written', async () => {
    people = { 'rutaamigoana@yopmail.com': OWNER_ID };
    const res = await postUsers(
      bundle(
        [user(), user('rutaamigoana@yopmail.com'), user('jose@gmail.com'), user('rutaamigoeva@yopmail.com', { sports: [] })],
        true
      )
    );
    expect(res.status).toBe(200);
    expect(await items(res)).toMatchObject([
      { status: 'valid', key: 'rutaamigojose@yopmail.com' },
      { status: 'skipped', reason: 'exists' },
      { status: 'failed', reason: 'invalid', field: 'email' },
      { status: 'failed', reason: 'invalid', field: 'sports' },
    ]);
    expect(supabase.createUser).not.toHaveBeenCalled();
    expect(createProfile).not.toHaveBeenCalled();
  });

  it('creates a confirmed account with the shared password and a finished profile', async () => {
    supabase.createUser.mockResolvedValue({ data: { user: { id: NEW_ID } }, error: null });
    vi.mocked(createProfile).mockResolvedValue(true);
    const res = await postUsers(bundle([user('RutaamigoJose@yopmail.com')]));
    expect(await items(res)).toMatchObject([{ status: 'created', id: NEW_ID }]);
    expect(supabase.createUser).toHaveBeenCalledWith({ email: 'rutaamigojose@yopmail.com', password: 'pre-secret', email_confirm: true });
    expect(createProfile).toHaveBeenCalledWith(NEW_ID, 'rutaamigojose@yopmail.com', expect.objectContaining({ name: 'José Martín', municipalityId: '28079' }));
  });

  it('reuses an account that already exists in Supabase', async () => {
    supabase.createUser.mockResolvedValue({ data: { user: null }, error: { status: 422, code: 'email_exists' } });
    supabase.listUsers.mockResolvedValue({ data: { users: [{ id: OWNER_ID, email: 'rutaamigojose@yopmail.com' }] }, error: null });
    vi.mocked(createProfile).mockResolvedValue(true);
    expect(await items(await postUsers(bundle([user()])))).toMatchObject([{ status: 'created', id: OWNER_ID }]);
    expect(supabase.deleteUser).not.toHaveBeenCalled();
  });

  it('removes the new account when the profile fails', async () => {
    supabase.createUser.mockResolvedValue({ data: { user: { id: NEW_ID } }, error: null });
    supabase.deleteUser.mockResolvedValue({ error: null });
    vi.mocked(createProfile).mockRejectedValue(new Error('db down'));
    expect(await items(await postUsers(bundle([user()])))).toMatchObject([{ status: 'failed', reason: 'error' }]);
    expect(supabase.deleteUser).toHaveBeenCalledWith(NEW_ID);
  });

  it('fails an unknown town without creating the account', async () => {
    vi.mocked(getMunicipality).mockResolvedValue(null);
    expect(await items(await postUsers(bundle([user()])))).toMatchObject([{ status: 'failed', field: 'municipalityId' }]);
    expect(supabase.createUser).not.toHaveBeenCalled();
  });
});

// ── Groups ─────────────────────────────────────────────────────────────────────

const group = (overrides: Record<string, unknown> = {}) => ({
  slug: 'runners-madrid-rio',
  name: 'Runners Madrid Río',
  type: 'local',
  municipalityId: '28079',
  sports: [{ sport: 'running', disciplines: ['road'] }],
  ownerEmail: 'rutaamigojose@yopmail.com',
  members: [{ email: 'rutaamigoana@yopmail.com', role: 'admin' }],
  ...overrides,
});

describe('POST /api/webadmin/groups/import', () => {
  beforeEach(() => {
    people = { 'rutaamigojose@yopmail.com': OWNER_ID, 'rutaamigoana@yopmail.com': MEMBER_ID };
    vi.mocked(createGroupInTx).mockResolvedValue({ id: NEW_ID, slug: 'runners-madrid-rio' });
  });

  it('validates slug, owner, members and cover', async () => {
    const res = await postGroups(
      bundle(
        [
          group({ slug: 'Bad Slug' }),
          group({ slug: 'suggestions' }),
          group({ slug: 'a', ownerEmail: 'jose@gmail.com' }),
          group({ slug: 'b', members: [{ email: 'rutaamigojose@yopmail.com' }] }),
          group({ slug: 'c', cover: { url: 'https://evil.example/x.jpg', credit: 'x' } }),
          group({ slug: 'd', type: 'local', municipalityId: undefined }),
        ],
        true
      )
    );
    expect((await items(res)).map((r) => r.field)).toEqual(['slug', 'slug', 'ownerEmail', 'members', 'cover.url', 'municipalityId']);
  });

  it('dry run: an existing slug is skipped, a missing person is a ref error', async () => {
    takenSlugs = ['runners-madrid-rio'];
    const res = await postGroups(
      bundle([group(), group({ slug: 'otro', members: [{ email: 'rutaamigonadie@yopmail.com' }] })], true)
    );
    expect(await items(res)).toMatchObject([
      { status: 'skipped', reason: 'exists' },
      { status: 'failed', reason: 'ref', field: 'members.0' },
    ]);
    expect(createGroupInTx).not.toHaveBeenCalled();
  });

  it('creates the group with its fixed slug, members and credited cover', async () => {
    okImage();
    const res = await postGroups(bundle([group({ cover: PHOTO })]));
    expect(await items(res)).toMatchObject([{ status: 'created', id: NEW_ID }]);
    expect(createGroupInTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: 'Runners Madrid Río' }), OWNER_ID, USER_ID, {
      slug: 'runners-madrid-rio',
    });
    const member = sqls.find((q) => q.sql.includes('import:group-member'))!;
    expect(member.params).toEqual([NEW_ID, MEMBER_ID, 'admin', USER_ID]);
    expect(swapGroupMainImage).toHaveBeenCalledWith(NEW_ID, `groups/${NEW_ID}/img-0123456789abcdef`, { activeOnly: false });
    expect(sqls.find((q) => q.sql.includes('import:group-credit'))!.params).toEqual([PHOTO.credit, NEW_ID]);
  });

  it('keeps the group when the photo cannot be downloaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    expect(await items(await postGroups(bundle([group({ cover: PHOTO })])))).toMatchObject([
      { status: 'created', reason: 'image' },
    ]);
  });
});

// ── Routes ─────────────────────────────────────────────────────────────────────

const POINTS = [
  [40.4190, -3.7225, 598],
  [40.4135, -3.7240, 596],
  [40.4070, -3.7215, 594],
];
const route = (overrides: Record<string, unknown> = {}) => ({
  title: 'Madrid Río',
  sports: ['running'],
  routeType: 'point_to_point',
  creatorEmail: 'rutaamigojose@yopmail.com',
  groups: ['runners-madrid-rio'],
  points: POINTS,
  ...overrides,
});

describe('POST /api/webadmin/routes/import', () => {
  beforeEach(() => {
    people = { 'rutaamigojose@yopmail.com': OWNER_ID };
    takenSlugs = ['runners-madrid-rio'];
    vi.mocked(createRoute).mockResolvedValue({ ok: true, id: NEW_ID, slug: 'madrid-rio-eeeeeeee' });
    vi.mocked(insertRouteImages).mockResolvedValue({ ok: true, items: [], mainImagePathBase: null });
  });

  it('validates the track points, stats typed by hand and groups', async () => {
    const res = await postRoutes(
      bundle(
        [
          route({ points: [[40.4, -3.7]] }),
          route({ title: 'Ruta b', points: [[91, -3.7], [40.4, -3.7]] }),
          route({ title: 'Ruta c', distanceKm: 5 }),
          route({ title: 'Ruta d', groups: ['Not A Slug'] }),
          route({ title: 'Ruta e', points: [[40.4, -3.7, 600], [40.4, -3.7, 600]] }),
        ],
        true
      )
    );
    expect((await items(res)).map((r) => r.field)).toEqual(['points', 'points', 'distanceKm', 'groups', 'points']);
  });

  it('dry run: unknown creator / group are ref errors, an existing title is skipped', async () => {
    existingRoutes = ['Madrid Río'];
    const res = await postRoutes(
      bundle([route(), route({ title: 'Ruta x', creatorEmail: 'rutaamigonadie@yopmail.com' }), route({ title: 'Ruta y', groups: ['otro'] })], true)
    );
    expect(await items(res)).toMatchObject([
      { status: 'skipped', reason: 'exists' },
      { status: 'failed', reason: 'ref', field: 'creatorEmail' },
      { status: 'failed', reason: 'ref', field: 'groups.0' },
    ]);
    expect(createRoute).not.toHaveBeenCalled();
  });

  it('creates the route from a GPX built from the points, lists it in its groups and adds the photo', async () => {
    okImage();
    vi.mocked(processAndSaveImage).mockResolvedValue(`routes/${NEW_ID}/img-0123456789abcdef`);
    const res = await postRoutes(bundle([route({ photo: PHOTO })]));
    expect(await items(res)).toMatchObject([{ status: 'created', id: NEW_ID }]);
    const [creator, payload, gpx, analysis] = vi.mocked(createRoute).mock.calls[0];
    expect(creator).toBe(OWNER_ID);
    expect(payload).toMatchObject({ title: 'Madrid Río', sports: ['running'] });
    expect(gpx?.originalName).toBe('Madrid Río.gpx');
    expect(analysis?.pointsCount).toBe(3);
    expect(sqls.find((q) => q.sql.includes('import:route-group'))!.params).toEqual([GROUP_ID, NEW_ID, OWNER_ID]);
    expect(insertRouteImages).toHaveBeenCalledWith(OWNER_ID, NEW_ID, [`routes/${NEW_ID}/img-0123456789abcdef`]);
    expect(sqls.find((q) => q.sql.includes('import:route-credit'))!.params[0]).toBe(PHOTO.credit);
  });
});

// ── Helpers ────────────────────────────────────────────────────────────────────

describe('buildGpx', () => {
  it('writes points that analyseGpx reads back', () => {
    const analysis = analyseGpx(buildGpx(POINTS, 'Río & <Manzanares>'));
    expect(analysis.pointsCount).toBe(3);
    expect(analysis.distanceKm).toBeGreaterThan(1);
    expect(analysis.distanceKm).toBeLessThan(1.5);
    expect(analysis.maxAltitudeM).toBe(598);
  });
});

describe('downloadImage', () => {
  it('retries after a 429 from Commons', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '1' } }))
      .mockResolvedValueOnce(new Response(new Uint8Array(8), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const pending = downloadImage(PHOTO.url);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).length).toBe(8);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
