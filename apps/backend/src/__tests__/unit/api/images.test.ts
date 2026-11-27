import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_LIMITS } from '@rutamigo/config';
import { query, withTransaction } from '@/lib/db';
import { FileValidationError } from '@/lib/local-files';
import type { AuthenticatedRequest } from '@/lib/middleware/withAuth';
import { DELETE as AVATAR_DELETE, PUT as AVATAR_PUT } from '@/app/api/private/me/avatar/route';
import { GET as LIST, POST as UPLOAD } from '@/app/api/private/meetups/[id]/images/route';
import { DELETE as REMOVE } from '@/app/api/private/meetups/[id]/images/[imageId]/route';
import { DELETE as GROUP_MAIN_DELETE, PUT as GROUP_MAIN_PUT } from '@/app/api/private/groups/[id]/main-image/route';
import { DELETE as ADMIN_MAIN_DELETE, PUT as ADMIN_MAIN_PUT } from '@/app/api/webadmin/groups/[id]/main-image/route';
import { GET as ADMIN_GALLERY, POST as ADMIN_GALLERY_ADD } from '@/app/api/webadmin/groups/[id]/images/route';
import { DELETE as ADMIN_GALLERY_DELETE } from '@/app/api/webadmin/groups/[id]/images/[imageId]/route';
import { GET as PUBLIC_DETAIL } from '@/app/api/public/meetups/[idOrSlug]/route';
import { fakeDb, makeRequest, OTHER_USER_ID, routeParams, summaryRow, THIRD_USER_ID, USER_ID } from '../../helpers';
import { addParticipant, baseGroup, isBlocked, M_GROUP_ID, MEETUP_ID, meetupHandler, newMeetupWorld, type MWorld } from '../../meetup-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({ auth: { getUser } }) }));

const files = vi.hoisted(() => ({ process: vi.fn(), quiet: vi.fn(), events: [] as string[] }));
vi.mock('@/lib/local-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-images')>()),
  processAndSaveImage: files.process,
  deleteLocalImagesQuietly: files.quiet,
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

const FOURTH_USER_ID = '55555555-5555-4555-8555-555555555555';
const GROUP_ID = '66666666-6666-4666-8666-666666666666';
const IMAGE_A = '77777777-7777-4777-8777-777777777777';
const pathOf = (folder: string, entity: string, n: number | string) => `${folder}/${entity}/t${n}-0123456789abcdef`;
const OLD_AVATAR = pathOf('profiles', USER_ID, 'old');

interface ImageRow {
  id: string;
  meetup_id: string;
  image_path_base: string;
  uploaded_by: string | null;
  created_at: Date;
}

interface State {
  world: MWorld;
  images: ImageRow[];
  cover: string | null;
  avatars: Record<string, string | null>;
  admin: boolean;
  group: { exists: boolean; active: boolean; visibility: string; main: string | null; members: Record<string, { role: string; status: string }> };
  gallery: { id: string; image_path_base: string; display_order: number; created_at: Date }[];
  failOn: string | null;
  /** Extra photos the locked re-count sees (another upload committed meanwhile). */
  raceExtra: number;
}

let s: State;
let processed = 0;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const tag = (sql: string) => /^\s*\/\* (?:image|meetup-image):([a-z-]+) \*\//.exec(sql);

function handler(sql: string, params: unknown[]) {
  const p = params as string[];
  const t = tag(sql);
  if (t) {
    const name = `${sql.includes('meetup-image:') ? 'meetup-image' : 'image'}:${t[1]}`;
    files.events.push(name);
    if (s.failOn === name) throw new Error('db down');
    switch (name) {
      case 'image:profile-exists':
        return { rows: p[0] in s.avatars ? [{}] : [] };
      case 'image:avatar-lock':
        return { rows: p[0] in s.avatars ? [{ avatar_path_base: s.avatars[p[0]] }] : [] };
      case 'image:avatar-set':
        s.avatars[p[1]] = p[0];
        return { rowCount: 1 };
      case 'image:group-main-lock': {
        const ok = s.group.exists && (s.group.active || !sql.includes('is_active'));
        return { rows: ok ? [{ main_image_path_base: s.group.main }] : [] };
      }
      case 'image:group-main-set':
        s.group.main = p[0];
        return { rowCount: 1 };
      case 'image:group-lock':
        return { rows: s.group.exists ? [{ id: GROUP_ID }] : [] };
      case 'image:group-count':
        return { rows: [{ count: String(s.gallery.length) }] };
      case 'image:group-next-order':
        return { rows: [{ next: s.gallery.length }] };
      case 'image:group-insert':
        (params[1] as string[]).forEach((path, i) =>
          s.gallery.push({ id: `g-${s.gallery.length}`, image_path_base: path, display_order: Number(params[3]) + i, created_at: new Date() })
        );
        return { rowCount: (params[1] as string[]).length };
      case 'image:group-list':
        return { rows: [...s.gallery] };
      case 'image:group-delete': {
        const row = s.gallery.find((g) => g.id === p[0]);
        s.gallery = s.gallery.filter((g) => g.id !== p[0]);
        return { rows: row ? [{ image_path_base: row.image_path_base }] : [] };
      }
      case 'meetup-image:counts': {
        const mine = s.images.filter((i) => i.meetup_id === p[0]);
        const extra = client.query.mock.calls.some(([q]) => q === sql) ? s.raceExtra : 0;
        return {
          rows: [{ total: String(mine.length + extra), mine: String(mine.filter((i) => i.uploaded_by === p[1]).length + extra) }],
        };
      }
      case 'meetup-image:list': {
        const viewer = p[0];
        const rows = s.images
          .filter((i) => i.meetup_id === p[1])
          .filter((i) => !i.uploaded_by || (s.world.profiles[i.uploaded_by] !== false && !isBlocked(s.world, viewer, i.uploaded_by)))
          .map((i) => ({
            ...(i.uploaded_by ? summaryRow(i.uploaded_by, `User ${i.uploaded_by.slice(0, 4)}`) : { user_id: null, name: null }),
            ...i,
            cursor_k: i.created_at.toISOString(),
          }));
        return { rows: rows.slice(0, Number(params[4])) };
      }
      case 'meetup-image:insert': {
        const inserted = (params[1] as string[]).map((path, i) => ({
          id: `i-${s.images.length + i}`,
          meetup_id: p[0],
          image_path_base: path,
          uploaded_by: p[2],
          created_at: new Date(Date.now() + i),
        }));
        s.images.push(...inserted);
        return { rows: inserted };
      }
      case 'meetup-image:set-cover':
        s.cover = s.cover ?? p[1];
        return { rows: [{ main_image_path_base: s.cover }] };
      case 'meetup-image:target': {
        const row = s.images.find((i) => i.id === p[0] && i.meetup_id === p[1]);
        return { rows: row ? [row] : [] };
      }
      case 'meetup-image:delete':
        s.images = s.images.filter((i) => i.id !== p[0]);
        return { rowCount: 1 };
      case 'meetup-image:move-cover':
        if (s.cover === p[1]) s.cover = s.images.find((i) => i.meetup_id === p[0])?.image_path_base ?? null;
        return { rows: [{ main_image_path_base: s.cover }] };
      default:
        return undefined;
    }
  }
  if (sql.startsWith('SELECT is_admin')) return { rows: [{ is_admin: s.admin, is_active: true }] };
  if (sql.startsWith('SELECT 1 FROM groups WHERE id = $1')) return { rows: s.group.exists ? [{}] : [] };
  if (sql.includes('SELECT id, slug, name, visibility, join_policy FROM groups')) {
    return {
      rows: s.group.exists && s.group.active ? [{ id: GROUP_ID, slug: 'g', name: 'G', visibility: s.group.visibility, join_policy: 'open' }] : [],
    };
  }
  if (sql.includes('FROM (SELECT 1) one')) {
    const m = s.group.members[p[1]];
    return { rows: [{ role: m?.role ?? null, status: m?.status ?? null, invitation_id: null }] };
  }
  if (sql.includes('meetup:public-images')) {
    return { rows: s.images.filter((i) => i.meetup_id === p[0]).slice(0, Number(params[1])).map((i) => ({ image_path_base: i.image_path_base })) };
  }
  return meetupHandler(s.world)(sql, params);
}

const as = (userId: string) => getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });

/** Multipart request; `auth: false` sends no Bearer token. */
function upload(fields: [string, string | Blob][] = [], { method = 'POST', auth = true } = {}): AuthenticatedRequest {
  const form = new FormData();
  for (const [key, value] of fields) {
    if (typeof value === 'string') form.append(key, value);
    else form.append(key, value, 'photo.jpg');
  }
  return new NextRequest('http://localhost/x', {
    method,
    body: form,
    headers: auth ? { authorization: 'Bearer token' } : {},
  }) as AuthenticatedRequest;
}
const plain = (method = 'GET', auth = true) =>
  makeRequest('/x', { method, headers: auth ? { authorization: 'Bearer token' } : {} });
const jpg = (bytes = 10) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
const photos = (n: number) => Array.from({ length: n }, () => ['photos', jpg()] as [string, Blob]);
const mp = (extra: Record<string, string> = {}) => routeParams({ id: MEETUP_ID, ...extra });
const gp = (extra: Record<string, string> = {}) => routeParams({ id: GROUP_ID, ...extra });
// `any` on purpose: response bodies are asserted loosely with toMatchObject.
const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; details?: any; error?: string };

const addImage = (uploadedBy: string | null, id = `seed-${s.images.length}`) => {
  const row = {
    id,
    meetup_id: MEETUP_ID,
    image_path_base: pathOf('meetups', MEETUP_ID, `s${s.images.length}`),
    uploaded_by: uploadedBy,
    created_at: new Date(1000 + s.images.length),
  };
  s.images.push(row);
  return row;
};
const inGroup = () => {
  s.world.group = baseGroup();
  (s.world.meetup as NonNullable<MWorld['meetup']>).group_id = M_GROUP_ID;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  processed = 0;
  files.events = [];
  files.process.mockImplementation(async (_buffer: Buffer, folder: string, entity: string) => {
    processed += 1;
    const path = pathOf(folder, entity, processed);
    files.events.push(`write:${path}`);
    return path;
  });
  files.quiet.mockImplementation(async (paths: (string | null)[]) => {
    for (const path of paths) if (path) files.events.push(`delete:${path}`);
  });
  s = {
    world: newMeetupWorld(),
    images: [],
    cover: null,
    avatars: { [USER_ID]: OLD_AVATAR },
    admin: true,
    group: { exists: true, active: true, visibility: 'public', main: null, members: {} },
    gallery: [],
    failOn: null,
    raceExtra: 0,
  };
  as(USER_ID);
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

// ── Auth tiers ───────────────────────────────────────────────────────────────────

describe('auth tiers', () => {
  it('401 without a token on every private and webadmin image handler; nothing is written', async () => {
    const responses = await Promise.all([
      AVATAR_PUT(upload([['avatar', jpg()]], { method: 'PUT', auth: false }), routeParams()),
      AVATAR_DELETE(plain('DELETE', false), routeParams()),
      LIST(plain('GET', false), mp()),
      UPLOAD(upload(photos(1), { auth: false }), mp()),
      REMOVE(plain('DELETE', false), mp({ imageId: IMAGE_A })),
      GROUP_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT', auth: false }), gp()),
      GROUP_MAIN_DELETE(plain('DELETE', false), gp()),
      ADMIN_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT', auth: false }), gp()),
      ADMIN_MAIN_DELETE(plain('DELETE', false), gp()),
      ADMIN_GALLERY(plain('GET', false), gp()),
      ADMIN_GALLERY_ADD(upload(photos(1), { auth: false }), gp()),
      ADMIN_GALLERY_DELETE(plain('DELETE', false), gp({ imageId: IMAGE_A })),
    ]);
    expect(responses.map((r) => r.status)).toEqual(responses.map(() => 401));
    expect(files.process).not.toHaveBeenCalled();
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('403 on the webadmin handlers for a signed-in non-admin', async () => {
    s.admin = false;
    const responses = await Promise.all([
      ADMIN_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT' }), gp()),
      ADMIN_MAIN_DELETE(plain('DELETE'), gp()),
      ADMIN_GALLERY(plain(), gp()),
      ADMIN_GALLERY_ADD(upload(photos(1)), gp()),
      ADMIN_GALLERY_DELETE(plain('DELETE'), gp({ imageId: IMAGE_A })),
    ]);
    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    expect(files.process).not.toHaveBeenCalled();
  });
});

// ── Avatar ───────────────────────────────────────────────────────────────────────

describe('PUT/DELETE /api/private/me/avatar', () => {
  it('stores the new avatar in profiles/<userId> and deletes the old files after the commit', async () => {
    const res = await AVATAR_PUT(upload([['avatar', jpg()]], { method: 'PUT' }), routeParams());
    expect(res.status).toBe(200);
    const { data } = await json(res);
    const fresh = pathOf('profiles', USER_ID, 1);
    expect(data).toEqual({ avatarPathBase: fresh });
    expect(files.process).toHaveBeenCalledWith(expect.any(Buffer), 'profiles', USER_ID);
    expect(s.avatars[USER_ID]).toBe(fresh);
    expect(files.events.indexOf(`delete:${OLD_AVATAR}`)).toBeGreaterThan(files.events.indexOf('image:avatar-set'));
    expect(files.events).not.toContain(`delete:${fresh}`);
    // Parameterized: the path and the token's user id travel as values.
    expect(callsWith('image:avatar-set')[0][1]).toEqual([fresh, USER_ID]);
  });

  it('deletes the new files when the database write fails', async () => {
    s.failOn = 'image:avatar-set';
    const res = await AVATAR_PUT(upload([['avatar', jpg()]], { method: 'PUT' }), routeParams());
    expect(res.status).toBe(500);
    expect((await json(res)).error).toBe('Internal server error');
    expect(files.quiet).toHaveBeenCalledWith([pathOf('profiles', USER_ID, 1)]);
    expect(files.events).not.toContain(`delete:${OLD_AVATAR}`);
  });

  it('404 no_profile before writing any file', async () => {
    as(OTHER_USER_ID);
    const res = await AVATAR_PUT(upload([['avatar', jpg()]], { method: 'PUT' }), routeParams());
    expect(res.status).toBe(404);
    expect((await json(res)).details).toEqual({ reason: 'no_profile' });
    expect(files.process).not.toHaveBeenCalled();
  });

  it('400 for unknown fields, a missing file, two files and bytes that are not a photo', async () => {
    let res = await AVATAR_PUT(upload([['avatar', jpg()], ['userId', OTHER_USER_ID]], { method: 'PUT' }), routeParams());
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'userId' });

    res = await AVATAR_PUT(upload([], { method: 'PUT' }), routeParams());
    expect((await json(res)).details).toEqual({ field: 'avatar', code: 'required' });

    res = await AVATAR_PUT(upload([['avatar', jpg()], ['avatar', jpg()]], { method: 'PUT' }), routeParams());
    expect((await json(res)).details).toEqual({ field: 'avatar', code: 'too_many' });
    expect(files.process).not.toHaveBeenCalled();

    files.process.mockRejectedValueOnce(new FileValidationError('The file is not a photo', 'invalid_image'));
    res = await AVATAR_PUT(upload([['avatar', jpg()]], { method: 'PUT' }), routeParams());
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'avatar', code: 'invalid_image' });
    expect(s.avatars[USER_ID]).toBe(OLD_AVATAR);
  });

  it('413 when the file is over 10 MB, from its size', async () => {
    const res = await AVATAR_PUT(upload([['avatar', jpg(IMAGE_LIMITS.maxBytes + 1)]], { method: 'PUT' }), routeParams());
    expect(res.status).toBe(413);
    expect((await json(res)).details).toEqual({ field: 'avatar', code: 'too_large' });
    expect(files.process).not.toHaveBeenCalled();
  });

  it('DELETE clears the column, then deletes the files', async () => {
    const res = await AVATAR_DELETE(plain('DELETE'), routeParams());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ avatarPathBase: null });
    expect(s.avatars[USER_ID]).toBeNull();
    expect(files.events.indexOf(`delete:${OLD_AVATAR}`)).toBeGreaterThan(files.events.indexOf('image:avatar-set'));
  });
});

// ── Meetup photos ────────────────────────────────────────────────────────────────

describe('GET /api/private/meetups/:id/images', () => {
  it('lists block-filtered photos with canDelete, canUpload and remaining', async () => {
    addParticipant(s.world, OTHER_USER_ID);
    addParticipant(s.world, THIRD_USER_ID);
    addImage(USER_ID);
    addImage(OTHER_USER_ID);
    addImage(THIRD_USER_ID);
    s.world.blocks.add(`${OTHER_USER_ID}|${THIRD_USER_ID}`);
    as(OTHER_USER_ID);
    const res = await LIST(plain(), mp());
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data.items.map((i: { uploadedBy: { userId: string } }) => i.uploadedBy.userId)).toEqual([USER_ID, OTHER_USER_ID]);
    expect(data.items.map((i: { canDelete: boolean }) => i.canDelete)).toEqual([false, true]);
    expect(data).toMatchObject({ canUpload: true, remaining: IMAGE_LIMITS.meetupPhotosPerUserMax - 1, nextCursor: null });
    const [sql, params] = callsWith('meetup-image:list')[0];
    expect(sql).toContain('blocked_users');
    expect(params.slice(0, 2)).toEqual([OTHER_USER_ID, MEETUP_ID]);
  });

  it('404 when the meetup is not visible; 400 for a bad id or cursor', async () => {
    (s.world.meetup as NonNullable<MWorld['meetup']>).visibility = 'private';
    as(FOURTH_USER_ID);
    expect((await LIST(plain(), mp())).status).toBe(404);
    expect((await LIST(plain(), routeParams({ id: 'nope' }))).status).toBe(400);
    const bad = makeRequest('/x?cursor=zzz', { headers: { authorization: 'Bearer token' } });
    expect((await LIST(bad, mp())).status).toBe(400);
  });
});

describe('POST /api/private/meetups/:id/images — who may upload', () => {
  const tryAs = async (userId: string) => {
    as(userId);
    s.world.profiles[userId] = true;
    return UPLOAD(upload(photos(1)), mp());
  };

  it('organiser: 201 with the stored photo, the cover set to it, meetups/<id> folder', async () => {
    const res = await tryAs(USER_ID);
    expect(res.status).toBe(201);
    const { data } = await json(res);
    const path = pathOf('meetups', MEETUP_ID, 1);
    expect(data.items).toEqual([expect.objectContaining({ pathBase: path, canDelete: true })]);
    expect(data.mainImagePathBase).toBe(path);
    expect(files.process).toHaveBeenCalledWith(expect.any(Buffer), 'meetups', MEETUP_ID);
    expect(callsWith('meetup-image:insert')[0][1]).toEqual([MEETUP_ID, [path], USER_ID]);
  });

  it('keeps an existing cover', async () => {
    s.cover = pathOf('meetups', MEETUP_ID, 'cover');
    const { data } = await json(await tryAs(USER_ID));
    expect(data.mainImagePathBase).toBe(s.cover);
  });

  it('signed-up participant 201; waitlisted, outsiders and plain group members 403 not_allowed', async () => {
    addParticipant(s.world, OTHER_USER_ID, 'signed_up');
    expect((await tryAs(OTHER_USER_ID)).status).toBe(201);

    addParticipant(s.world, THIRD_USER_ID, 'waitlisted');
    let res = await tryAs(THIRD_USER_ID);
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_allowed' });

    expect((await tryAs(FOURTH_USER_ID)).status).toBe(403);

    inGroup();
    s.world.members[FOURTH_USER_ID] = { role: 'member', status: 'active' };
    res = await tryAs(FOURTH_USER_ID);
    expect(res.status).toBe(403);
    expect(files.process).toHaveBeenCalledTimes(1);
  });

  it('owner / admin of the meetup group may upload without being in the meetup', async () => {
    inGroup();
    s.world.members[FOURTH_USER_ID] = { role: 'admin', status: 'active' };
    expect((await tryAs(FOURTH_USER_ID)).status).toBe(201);
  });

  it('404 when the meetup is hidden; 409 meetup_cancelled', async () => {
    (s.world.meetup as NonNullable<MWorld['meetup']>).visibility = 'private';
    expect((await tryAs(FOURTH_USER_ID)).status).toBe(404);
    (s.world.meetup as NonNullable<MWorld['meetup']>).status = 'cancelled';
    const res = await tryAs(USER_ID);
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'meetup_cancelled' });
    expect(files.process).not.toHaveBeenCalled();
  });
});

describe('POST /api/private/meetups/:id/images — limits and rollback', () => {
  it('409 image_limit per meetup and per person, before processing', async () => {
    for (let i = 0; i < IMAGE_LIMITS.meetupPhotosMax; i += 1) addImage(null);
    let res = await UPLOAD(upload(photos(1)), mp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'image_limit', scope: 'meetup', max: IMAGE_LIMITS.meetupPhotosMax, remaining: 0 });

    s.images = [];
    for (let i = 0; i < IMAGE_LIMITS.meetupPhotosPerUserMax - 1; i += 1) addImage(USER_ID);
    res = await UPLOAD(upload(photos(2)), mp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toMatchObject({ reason: 'image_limit', scope: 'user', remaining: 1 });
    expect(files.process).not.toHaveBeenCalled();
  });

  it('400 too_many above 5 per request; 413 when one photo is too big', async () => {
    let res = await UPLOAD(upload(photos(IMAGE_LIMITS.perRequestMax + 1)), mp());
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'photos', code: 'too_many' });
    res = await UPLOAD(upload([['photos', jpg()], ['photos', jpg(IMAGE_LIMITS.maxBytes + 1)]]), mp());
    expect(res.status).toBe(413);
    res = await UPLOAD(upload([...photos(1), ['caption', 'hola']]), mp());
    expect((await json(res)).details).toEqual({ field: 'caption' });
    expect(files.process).not.toHaveBeenCalled();
  });

  it('a bad second photo deletes the first one and stores nothing', async () => {
    files.process
      .mockImplementationOnce(async () => pathOf('meetups', MEETUP_ID, 'first'))
      .mockRejectedValueOnce(new FileValidationError('The file is not a photo', 'invalid_image'));
    const res = await UPLOAD(upload(photos(2)), mp());
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'photos', code: 'invalid_image' });
    expect(files.quiet).toHaveBeenCalledWith([pathOf('meetups', MEETUP_ID, 'first')]);
    expect(callsWith('meetup-image:insert')).toHaveLength(0);
  });

  it('deletes the written files when the insert fails (500)', async () => {
    s.failOn = 'meetup-image:insert';
    const res = await UPLOAD(upload(photos(2)), mp());
    expect(res.status).toBe(500);
    expect(files.quiet).toHaveBeenCalledWith([pathOf('meetups', MEETUP_ID, 1), pathOf('meetups', MEETUP_ID, 2)]);
    expect(s.images).toHaveLength(0);
  });

  it('re-checks the limit with the meetup locked and deletes the files when a parallel upload won', async () => {
    s.raceExtra = IMAGE_LIMITS.meetupPhotosPerUserMax;
    const res = await UPLOAD(upload(photos(1)), mp());
    expect(res.status).toBe(409);
    expect(callsWith('meetup:access').some(([sql]) => sql.includes('FOR UPDATE OF m'))).toBe(true);
    expect(files.quiet).toHaveBeenCalledWith([pathOf('meetups', MEETUP_ID, 1)]);
    expect(callsWith('meetup-image:insert')).toHaveLength(0);
  });
});

describe('DELETE /api/private/meetups/:id/images/:imageId', () => {
  it('the uploader deletes their photo: row first, files after, cover moved to the next photo', async () => {
    addParticipant(s.world, OTHER_USER_ID);
    const first = addImage(OTHER_USER_ID, IMAGE_A);
    const second = addImage(USER_ID);
    s.cover = first.image_path_base;
    as(OTHER_USER_ID);
    const res = await REMOVE(plain('DELETE'), mp({ imageId: IMAGE_A }));
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ id: IMAGE_A, deleted: true, mainImagePathBase: second.image_path_base });
    expect(files.events.indexOf(`delete:${first.image_path_base}`)).toBeGreaterThan(files.events.indexOf('meetup-image:delete'));
  });

  it('organiser and group admins delete anyone\'s; other participants get 403 not_allowed', async () => {
    addParticipant(s.world, OTHER_USER_ID);
    addParticipant(s.world, THIRD_USER_ID);
    addImage(OTHER_USER_ID, IMAGE_A);
    as(THIRD_USER_ID);
    let res = await REMOVE(plain('DELETE'), mp({ imageId: IMAGE_A }));
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_allowed' });
    expect(files.quiet).not.toHaveBeenCalled();

    inGroup();
    s.world.members[THIRD_USER_ID] = { role: 'owner', status: 'active' };
    expect((await REMOVE(plain('DELETE'), mp({ imageId: IMAGE_A }))).status).toBe(200);

    addImage(OTHER_USER_ID, IMAGE_A);
    as(USER_ID);
    expect((await REMOVE(plain('DELETE'), mp({ imageId: IMAGE_A }))).status).toBe(200);
  });

  it('404 image_not_found for a photo of another meetup or none; 400 bad id', async () => {
    const res = await REMOVE(plain('DELETE'), mp({ imageId: IMAGE_A }));
    expect(res.status).toBe(404);
    expect((await json(res)).details).toEqual({ reason: 'image_not_found' });
    expect((await REMOVE(plain('DELETE'), mp({ imageId: 'x' }))).status).toBe(400);
  });
});

describe('public meetup detail', () => {
  it('previews the first photos (path bases only)', async () => {
    addImage(USER_ID);
    const res = await PUBLIC_DETAIL(makeRequest('/x'), { params: Promise.resolve({ idOrSlug: MEETUP_ID }) });
    expect((await json(res)).data.images).toEqual([s.images[0].image_path_base]);
    expect(callsWith('meetup:public-images')[0][1]).toEqual([MEETUP_ID, IMAGE_LIMITS.meetupPreview]);
  });
});

// ── Groups ───────────────────────────────────────────────────────────────────────

describe('PUT/DELETE /api/private/groups/:id/main-image', () => {
  it('owner and admins replace it (groups/<id>, old files deleted after the commit)', async () => {
    s.group.main = pathOf('groups', GROUP_ID, 'old');
    s.group.members[USER_ID] = { role: 'admin', status: 'active' };
    const res = await GROUP_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT' }), gp());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ id: GROUP_ID, mainImagePathBase: pathOf('groups', GROUP_ID, 1) });
    expect(files.process).toHaveBeenCalledWith(expect.any(Buffer), 'groups', GROUP_ID);
    expect(files.events.indexOf(`delete:${pathOf('groups', GROUP_ID, 'old')}`)).toBeGreaterThan(files.events.indexOf('image:group-main-set'));
    expect(callsWith('image:group-main-lock')[0][0]).toContain('is_active');
  });

  it('members get 403 not_group_manager, hidden groups 404, before any file is written', async () => {
    s.group.members[USER_ID] = { role: 'member', status: 'active' };
    let res = await GROUP_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT' }), gp());
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_group_manager' });
    expect((await GROUP_MAIN_DELETE(plain('DELETE'), gp())).status).toBe(403);

    s.group.members = {};
    s.group.visibility = 'private';
    res = await GROUP_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT' }), gp());
    expect(res.status).toBe(404);
    expect(files.process).not.toHaveBeenCalled();
  });

  it('DELETE clears it for the owner', async () => {
    s.group.main = pathOf('groups', GROUP_ID, 'old');
    s.group.members[USER_ID] = { role: 'owner', status: 'active' };
    const res = await GROUP_MAIN_DELETE(plain('DELETE'), gp());
    expect((await json(res)).data).toEqual({ id: GROUP_ID, mainImagePathBase: null });
    expect(files.quiet).toHaveBeenCalledWith([pathOf('groups', GROUP_ID, 'old')]);
  });
});

describe('webadmin group images', () => {
  it('main image: replaces it also on inactive groups; 404 for unknown groups', async () => {
    s.group.active = false;
    let res = await ADMIN_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT' }), gp());
    expect(res.status).toBe(200);
    expect(s.group.main).toBe(pathOf('groups', GROUP_ID, 1));
    expect(callsWith('image:group-main-lock')[0][0]).not.toContain('is_active');
    expect((await ADMIN_MAIN_DELETE(plain('DELETE'), gp())).status).toBe(200);
    expect(s.group.main).toBeNull();

    s.group.exists = false;
    res = await ADMIN_MAIN_PUT(upload([['image', jpg()]], { method: 'PUT' }), gp());
    expect(res.status).toBe(404);
    expect(files.process).toHaveBeenCalledTimes(1);
  });

  it('gallery: lists, appends in order, 409 when full, rollback on insert failure, delete', async () => {
    let res = await ADMIN_GALLERY_ADD(upload(photos(2)), gp());
    expect(res.status).toBe(201);
    let { data } = await json(res);
    expect(data.max).toBe(IMAGE_LIMITS.groupGalleryMax);
    expect(data.items.map((i: { displayOrder: number }) => i.displayOrder)).toEqual([0, 1]);
    expect(callsWith('image:group-insert')[0][1]).toEqual([GROUP_ID, [pathOf('groups', GROUP_ID, 1), pathOf('groups', GROUP_ID, 2)], USER_ID, 0]);

    ({ data } = await json(await ADMIN_GALLERY(plain(), gp())));
    expect(data.items).toHaveLength(2);

    while (s.gallery.length < IMAGE_LIMITS.groupGalleryMax) {
      s.gallery.push({ id: `x${s.gallery.length}`, image_path_base: 'x', display_order: s.gallery.length, created_at: new Date() });
    }
    res = await ADMIN_GALLERY_ADD(upload(photos(1)), gp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toMatchObject({ reason: 'image_limit', remaining: 0 });

    s.gallery = [];
    s.failOn = 'image:group-insert';
    res = await ADMIN_GALLERY_ADD(upload(photos(1)), gp());
    expect(res.status).toBe(500);
    expect(files.quiet).toHaveBeenLastCalledWith([pathOf('groups', GROUP_ID, 3)]);

    s.failOn = null;
    s.gallery = [{ id: IMAGE_A, image_path_base: pathOf('groups', GROUP_ID, 'g'), display_order: 0, created_at: new Date() }];
    res = await ADMIN_GALLERY_DELETE(plain('DELETE'), gp({ imageId: IMAGE_A }));
    expect((await json(res)).data).toEqual({ id: IMAGE_A, deleted: true });
    expect(files.quiet).toHaveBeenLastCalledWith([pathOf('groups', GROUP_ID, 'g')]);
    expect((await ADMIN_GALLERY_DELETE(plain('DELETE'), gp({ imageId: IMAGE_A }))).status).toBe(404);
  });
});
