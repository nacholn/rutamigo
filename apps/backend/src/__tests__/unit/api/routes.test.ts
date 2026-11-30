import { readFileSync } from 'fs';
import { join } from 'path';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTE_LIMITS } from '@rutamigo/config';
import { query, withTransaction } from '@/lib/db';
import type { AuthenticatedRequest } from '@/lib/middleware/withAuth';
import { GET as LIST, POST as CREATE } from '@/app/api/private/routes/route';
import { DELETE as REMOVE, GET as DETAIL, PATCH } from '@/app/api/private/routes/[id]/route';
import { GET as IMAGES, POST as ADD_IMAGES } from '@/app/api/private/routes/[id]/images/route';
import { DELETE as REMOVE_IMAGE } from '@/app/api/private/routes/[id]/images/[imageId]/route';
import { GET as GROUP_ROUTES } from '@/app/api/private/groups/[id]/routes/route';
import { DELETE as DETACH, POST as ATTACH } from '@/app/api/private/groups/[id]/routes/[routeId]/route';
import { GET as PUBLIC_LIST } from '@/app/api/public/routes/route';
import { GET as PUBLIC_DETAIL } from '@/app/api/public/routes/[slug]/route';
import { GET as ADMIN_LIST } from '@/app/api/webadmin/routes/route';
import { DELETE as ADMIN_DELETE, GET as ADMIN_DETAIL, PATCH as ADMIN_PATCH } from '@/app/api/webadmin/routes/[id]/route';
import { authHeaders, fakeDb, makeRequest, noParams, OTHER_USER_ID, routeParams, THIRD_USER_ID, USER_ID } from '../../helpers';
import { IMG_1, newRouteWorld, pathOf, R_GROUP, ROUTE_A, ROUTE_B, routeHandler, routeRow, type RWorld } from '../../route-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({ auth: { getUser } }) }));

const files = vi.hoisted(() => ({ events: [] as string[], n: 0, saveGpx: vi.fn(), deleteGpx: vi.fn(), process: vi.fn(), quiet: vi.fn() }));
vi.mock('@/lib/local-files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-files')>()),
  saveRouteGpx: files.saveGpx,
  deleteStoredFile: files.deleteGpx,
}));
vi.mock('@/lib/local-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-images')>()),
  processAndSaveImage: files.process,
  deleteLocalImagesQuietly: files.quiet,
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };
const fixture = readFileSync(join(__dirname, '../../fixtures/loop.gpx'));
const OLD_GPX = `/uploads/files/routes/${ROUTE_A}/11111111-0000-4000-8000-000000000000.gpx`;

let w: RWorld;

const as = (userId: string) => getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
// `any` on purpose: response bodies are asserted loosely with toMatchObject.
const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; error?: string; details?: any };
const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });
const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));

function multipart(fields: [string, string | Blob][], method = 'POST', name = 'Mi ruta.gpx'): AuthenticatedRequest {
  const form = new FormData();
  for (const [k, v] of fields) {
    if (typeof v === 'string') form.append(k, v);
    else form.append(k, v, name);
  }
  return new NextRequest('http://localhost/x', { method, body: form, headers: { authorization: 'Bearer token' } }) as AuthenticatedRequest;
}
const gpxBlob = (buf: Buffer = fixture) => new Blob([new Uint8Array(buf)], { type: 'application/gpx+xml' });
const rp = (params: Record<string, string> = {}) => routeParams({ id: ROUTE_A, ...params });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  as(USER_ID);
  w = newRouteWorld(USER_ID);
  w.profiles = { [USER_ID]: { is_active: true }, [OTHER_USER_ID]: { is_active: true }, [THIRD_USER_ID]: { is_active: true, is_admin: true } };
  files.events = w.events;
  files.n = 0;
  files.saveGpx.mockImplementation(async (_b: Buffer, id: string) => {
    files.n += 1;
    w.events.push('file:save-gpx');
    return `/uploads/files/routes/${id}/0000000${files.n}-0000-4000-8000-000000000000.gpx`;
  });
  files.deleteGpx.mockImplementation(async (p: string) => {
    w.events.push(`file:delete-gpx:${p}`);
  });
  files.process.mockImplementation(async (_b: Buffer, folder: string, id: string) => {
    files.n += 1;
    w.events.push('file:save-image');
    return `${folder}/${id}/n${files.n}-0123456789abcdef`;
  });
  files.quiet.mockImplementation(async (paths: (string | null)[]) => {
    w.events.push(`file:delete-images:${paths.filter(Boolean).join(',')}`);
  });
  const handler = routeHandler(w);
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

describe('auth tiers', () => {
  it('private endpoints need a token; webadmin needs an admin', async () => {
    expect((await LIST(req('/api/private/routes', 'GET', undefined, false), noParams)).status).toBe(401);
    expect((await CREATE(req('/api/private/routes', 'POST', {}, false), noParams)).status).toBe(401);
    expect((await ATTACH(req('/x', 'POST', undefined, false), routeParams({ id: R_GROUP, routeId: ROUTE_A }))).status).toBe(401);
    expect((await ADMIN_LIST(req('/api/webadmin/routes'), noParams)).status).toBe(403);
    expect((await ADMIN_DELETE(req('/x', 'DELETE'), rp())).status).toBe(403);
  });

  it('blocked accounts get 403', async () => {
    w.profiles[USER_ID].is_active = false;
    expect((await LIST(req('/api/private/routes'), noParams)).status).toBe(403);
  });
});

describe('POST /api/private/routes (manual, JSON)', () => {
  const body = { title: 'Ruta del faro', sports: ['trail', 'trekking'], municipalityId: '36057', distanceKm: 10, elevationGainM: 600 };
  const create = (b: Record<string, unknown>) => CREATE(req('/api/private/routes', 'POST', b), noParams);

  it('creates the route with estimates per sport and returns the detail', async () => {
    const res = await create({ ...body, estimatedMinutes: { trekking: 200 } });
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data).toMatchObject({
      title: 'Ruta del faro',
      distanceKm: 10,
      hasGpx: false,
      polyline: null,
      permissions: { canEdit: true, canDelete: true, canUploadImages: true },
      sports: [
        { sport: 'trail', estimatedMinutes: 111, estimateIsManual: false },
        { sport: 'trekking', estimatedMinutes: 200, estimateIsManual: true },
      ],
    });
    expect(data.slug).toMatch(/^ruta-del-faro-[0-9a-f]{8}$/);
    expect(w.routes[data.id].created_by).toBe(USER_ID);
    expect(files.saveGpx).not.toHaveBeenCalled();
  });

  it('passes values as parameters, never in the SQL', async () => {
    await create({ ...body, title: "x'); DROP TABLE routes;--" });
    const [sql, params] = callsWith('route:insert')[0];
    expect(sql).not.toContain('DROP');
    expect(params).toContain("x'); DROP TABLE routes;--");
  });

  it('400 per invalid field, unknown keys and catalogue / town checks', async () => {
    const cases: [Record<string, unknown>, Record<string, unknown>][] = [
      [{ ...body, title: '' }, { field: 'title', code: 'required' }],
      [{ ...body, sports: ['swimming'] }, { field: 'sports', code: 'invalid', index: 0 }],
      [{ ...body, distanceKm: undefined }, { field: 'distanceKm', code: 'required' }],
      [{ ...body, municipalityId: '99999' }, { field: 'municipalityId', code: 'not_found' }],
      [{ ...body, createdBy: OTHER_USER_ID }, { field: 'createdBy' }],
    ];
    for (const [b, details] of cases) {
      const res = await create(b);
      expect(res.status).toBe(400);
      expect((await json(res)).details).toEqual(details);
    }
    w.inactiveSports.add('trekking');
    expect((await json(await create(body))).details).toEqual({ field: 'sports', code: 'not_found', index: 1 });
    expect(callsWith('route:insert')).toHaveLength(0);
  });

  it('403 no_profile before onboarding', async () => {
    delete w.profiles[USER_ID];
    const res = await create(body);
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'no_profile' });
  });
});

describe('POST /api/private/routes (GPX upload)', () => {
  const fields = (extra: [string, string | Blob][] = []): [string, string | Blob][] => [
    ['title', 'Vuelta al cuadrado'],
    ['sports', 'trail'],
    ['sports', 'running'],
    ['gpx', gpxBlob()],
    ...extra,
  ];

  it('computes stats, start town, loop, polyline and map preview', async () => {
    const res = await CREATE(multipart(fields()), noParams);
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data).toMatchObject({
      distanceKm: 3.88,
      elevationGainM: 50,
      elevationLossM: 50,
      maxAltitudeM: 151,
      minAltitudeM: 100,
      routeType: 'circular',
      municipality: { id: '36057' },
      startLatitude: 42,
      endLongitude: -8.7,
      pointsCount: 41,
      hasGpx: true,
      gpxOriginalName: 'Mi ruta.gpx',
      bbox: { minLatitude: 42, maxLatitude: 42.01 },
    });
    expect(data.polyline.length).toBeGreaterThan(1);
    expect(data.polyline.length).toBeLessThanOrEqual(ROUTE_LIMITS.polylineMaxPoints);
    expect(data.gpxUrl).toMatch(/^\/uploads\/files\/routes\/.+\.gpx$/);
    expect(data.mapImagePathBase).toMatch(/^routes\//);
    expect(data.mainImagePathBase).toBe(data.mapImagePathBase);
    expect(files.process).toHaveBeenCalledWith(expect.any(Buffer), 'routes', data.id);
    expect(data.sports.map((s: { sport: string }) => s.sport)).toEqual(['trail', 'running']);
  });

  it('typed stats with a GPX → 400 not_applicable; a bad GPX → 400 { field: gpx } with nothing written', async () => {
    let res = await CREATE(multipart(fields([['distanceKm', '5']])), noParams);
    expect((await json(res)).details).toEqual({ field: 'distanceKm', code: 'not_applicable' });

    const xxe = Buffer.from('<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/passwd">]><gpx>&x;</gpx>');
    res = await CREATE(multipart([['title', 'Mala'], ['sports', 'trail'], ['gpx', gpxBlob(xxe)]]), noParams);
    expect(res.status).toBe(400);
    expect((await json(res)).details).toEqual({ field: 'gpx', code: 'invalid_file' });

    res = await CREATE(multipart([['title', 'Foto'], ['sports', 'trail'], ['gpx', gpxBlob(Buffer.from('\x89PNG....'))]]), noParams);
    expect((await json(res)).details).toEqual({ field: 'gpx', code: 'invalid_file' });
    expect(files.saveGpx).not.toHaveBeenCalled();
    expect(callsWith('route:insert')).toHaveLength(0);
  });

  it('413 for a file over the limit (from file.size), 400 for an unknown form field', async () => {
    const big = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]);
    let res = await CREATE(multipart([['title', 'Grande'], ['sports', 'trail'], ['gpx', big]]), noParams);
    expect(res.status).toBe(413);
    expect((await json(res)).details).toMatchObject({ field: 'gpx', code: 'too_large' });
    res = await CREATE(multipart(fields([['createdBy', OTHER_USER_ID]])), noParams);
    expect((await json(res)).details).toEqual({ field: 'createdBy' });
  });

  it('a start far from any town needs municipalityId', async () => {
    const far = Buffer.from(
      '<?xml version="1.0"?><gpx><trk><trkseg><trkpt lat="10" lon="10"/><trkpt lat="10.01" lon="10"/></trkseg></trk></gpx>'
    );
    let res = await CREATE(multipart([['title', 'Lejos'], ['sports', 'trail'], ['gpx', gpxBlob(far)]]), noParams);
    expect((await json(res)).details).toEqual({ field: 'municipalityId', code: 'required' });
    res = await CREATE(multipart([['title', 'Lejos'], ['sports', 'trail'], ['municipalityId', '36038'], ['gpx', gpxBlob(far)]]), noParams);
    expect(res.status).toBe(201);
    expect((await json(res)).data.routeType).toBe('point_to_point');
  });

  it('deletes the new files when the insert fails', async () => {
    w.failOn = 'route:insert';
    const res = await CREATE(multipart(fields()), noParams);
    expect(res.status).toBe(500);
    expect((await json(res)).error).toBe('Internal server error');
    expect(files.deleteGpx).toHaveBeenCalledTimes(1);
    expect(w.events.some((e) => e.startsWith('file:delete-images:routes/'))).toBe(true);
  });
});

describe('GET /api/private/routes', () => {
  it('validates filters and passes them as parameters', async () => {
    for (const [qs, field] of [
      ['sport=swimming', 'sport'],
      ['distanceMin=10&distanceMax=5', 'distanceMax'],
      ['mine=yes', 'mine'],
      ['groupId=x', 'groupId'],
      ['radiusKm=10', 'near'],
    ]) {
      const res = await LIST(req(`/api/private/routes?${qs}`), noParams);
      expect(res.status).toBe(400);
      expect((await json(res)).details).toEqual({ field });
    }
    w.searchRows = [{ ...routeRow(), municipality_name: 'Vigo', province_name: 'Pontevedra', has_gpx: false, sports: [], cursor_k: '2026-11-20T10:00:00.000000Z' }];
    const res = await LIST(req('/api/private/routes?q=faro&sport=trail&distanceMax=20&mine=true'), noParams);
    expect(res.status).toBe(200);
    expect((await json(res)).data.items[0]).toMatchObject({ id: ROUTE_A, distanceKm: 12.5 });
    const [sql, params] = callsWith('route:search')[0];
    expect(sql).toContain('r.deleted_at IS NULL');
    expect(params.slice(0, 8)).toEqual([USER_ID, '%faro%', 'trail', null, null, null, 20, true]);
  });

  it('groupId of a group I cannot see → 400', async () => {
    w.groups[R_GROUP].visibility = 'private';
    const res = await LIST(req(`/api/private/routes?groupId=${R_GROUP}`), noParams);
    expect((await json(res)).details).toEqual({ field: 'groupId' });
  });
});

describe('GET /api/private/routes/:idOrSlug', () => {
  it('by id and by slug, with permissions', async () => {
    let res = await DETAIL(req('/x'), rp());
    expect((await json(res)).data).toMatchObject({ id: ROUTE_A, permissions: { canEdit: true, canDelete: true } });
    as(OTHER_USER_ID);
    res = await DETAIL(req('/x'), routeParams({ id: 'ruta-del-faro-a0000000' }));
    expect((await json(res)).data).toMatchObject({ permissions: { canEdit: false, canDelete: false }, createdBy: { name: 'Owner' } });
    expect((await DETAIL(req('/x'), routeParams({ id: 'Bad Slug!' }))).status).toBe(400);
  });

  it('unpublished: owner and group managers only; deleted: nobody', async () => {
    w.routes[ROUTE_A].is_published = false;
    expect((await DETAIL(req('/x'), rp())).status).toBe(200);
    as(OTHER_USER_ID);
    expect((await DETAIL(req('/x'), rp())).status).toBe(404);
    w.groupRoutes.push({ group_id: R_GROUP, route_id: ROUTE_A, created_at: new Date() });
    w.members[R_GROUP][OTHER_USER_ID] = { role: 'admin', status: 'active' };
    const res = await DETAIL(req('/x'), rp());
    expect((await json(res)).data.permissions).toEqual({ canEdit: true, canDelete: false, canUploadImages: true });
    w.routes[ROUTE_A].deleted_at = new Date();
    as(USER_ID);
    expect((await DETAIL(req('/x'), rp())).status).toBe(404);
  });
});

describe('PATCH /api/private/routes/:id', () => {
  const patch = (b: Record<string, unknown>) => PATCH(req('/x', 'PATCH', b), rp());

  it('owner edits; others 403; group admins may', async () => {
    let res = await patch({ title: 'Nuevo título', terrain: ['trail'], difficulty: 'advanced' });
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ title: 'Nuevo título', terrain: ['trail'], difficulty: 'advanced' });
    const [sql] = callsWith('route:update')[0];
    expect(sql).not.toContain('Nuevo');

    as(OTHER_USER_ID);
    res = await patch({ title: 'Otro' });
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_route_editor' });

    w.groupRoutes.push({ group_id: R_GROUP, route_id: ROUTE_A, created_at: new Date() });
    w.members[R_GROUP][OTHER_USER_ID] = { role: 'member', status: 'active' };
    expect((await patch({ title: 'Otro' })).status).toBe(403);
    w.members[R_GROUP][OTHER_USER_ID] = { role: 'admin', status: 'active' };
    expect((await patch({ title: 'Otro' })).status).toBe(200);
  });

  it('manual distance recomputes automatic estimates and keeps manual ones', async () => {
    w.sports[ROUTE_A] = [
      { sport: 'trail', estimated_minutes: 120, estimate_is_manual: false },
      { sport: 'trekking', estimated_minutes: 500, estimate_is_manual: true },
    ];
    const res = await patch({ distanceKm: 20 });
    expect((await json(res)).data.sports).toEqual([
      { sport: 'trail', estimatedMinutes: 168, estimateIsManual: false },
      { sport: 'trekking', estimatedMinutes: 500, estimateIsManual: true },
    ]);
  });

  it('stats of a GPX route cannot be typed', async () => {
    w.routes[ROUTE_A].gpx_file_path = OLD_GPX;
    const res = await patch({ elevationGainM: 10 });
    expect((await json(res)).details).toEqual({ field: 'elevationGainM', code: 'not_applicable' });
  });

  it('a new GPX replaces stats and files; old files go only after the commit', async () => {
    const oldMap = pathOf(ROUTE_A, 'oldmap');
    Object.assign(w.routes[ROUTE_A], { gpx_file_path: OLD_GPX, map_image_path_base: oldMap, main_image_path_base: oldMap });
    const res = await PATCH(multipart([['gpx', gpxBlob()]], 'PATCH'), rp());
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data).toMatchObject({ distanceKm: 3.88, elevationGainM: 50, pointsCount: 41 });
    expect(data.gpxUrl).not.toBe(OLD_GPX);
    expect(data.mainImagePathBase).toBe(data.mapImagePathBase);
    expect(data.mapImagePathBase).not.toBe(oldMap);
    const e = w.events;
    expect(e.indexOf('route:update')).toBeGreaterThan(e.indexOf('file:save-gpx'));
    expect(e.indexOf(`file:delete-gpx:${OLD_GPX}`)).toBeGreaterThan(e.indexOf('route:update'));
    expect(e.indexOf(`file:delete-images:${oldMap}`)).toBeGreaterThan(e.indexOf('route:update'));
  });

  it('a photo stays the main image when the GPX changes', async () => {
    const photo = pathOf(ROUTE_A, 'photo');
    Object.assign(w.routes[ROUTE_A], { gpx_file_path: OLD_GPX, map_image_path_base: pathOf(ROUTE_A, 'oldmap'), main_image_path_base: photo });
    const res = await PATCH(multipart([['gpx', gpxBlob()]], 'PATCH'), rp());
    expect((await json(res)).data.mainImagePathBase).toBe(photo);
  });

  it('a failed update deletes the new files and keeps the old ones', async () => {
    Object.assign(w.routes[ROUTE_A], { gpx_file_path: OLD_GPX });
    w.failOn = 'route:update';
    const res = await PATCH(multipart([['gpx', gpxBlob()]], 'PATCH'), rp());
    expect(res.status).toBe(500);
    expect(files.deleteGpx).toHaveBeenCalledTimes(1);
    expect(files.deleteGpx.mock.calls[0][0]).not.toBe(OLD_GPX);
    expect(w.routes[ROUTE_A].gpx_file_path).toBe(OLD_GPX);
  });

  it('a non-editor is refused before the GPX is processed', async () => {
    as(OTHER_USER_ID);
    const res = await PATCH(multipart([['gpx', gpxBlob()]], 'PATCH'), rp());
    expect(res.status).toBe(403);
    expect(files.saveGpx).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/private/routes/:id', () => {
  it('owner only', async () => {
    as(OTHER_USER_ID);
    const res = await REMOVE(req('/x', 'DELETE'), rp());
    expect(res.status).toBe(403);
    expect((await json(res)).details).toEqual({ reason: 'not_route_owner' });
    expect(w.routes[ROUTE_A].deleted_at).toBeNull();
  });

  it('referenced by meetups → soft delete, files kept, removed from groups', async () => {
    Object.assign(w.routes[ROUTE_A], { gpx_file_path: OLD_GPX });
    w.refs[ROUTE_A] = { meetups: 2, series: 0 };
    w.groupRoutes.push({ group_id: R_GROUP, route_id: ROUTE_A, created_at: new Date() });
    const res = await REMOVE(req('/x', 'DELETE'), rp());
    expect((await json(res)).data).toEqual({ id: ROUTE_A, mode: 'soft' });
    expect(w.routes[ROUTE_A].deleted_at).not.toBeNull();
    expect(w.groupRoutes).toHaveLength(0);
    expect(files.deleteGpx).not.toHaveBeenCalled();
    expect((await DETAIL(req('/x'), rp())).status).toBe(404);
  });

  it('unreferenced → hard delete with its files after the commit', async () => {
    Object.assign(w.routes[ROUTE_A], { gpx_file_path: OLD_GPX, map_image_path_base: pathOf(ROUTE_A, 'map') });
    w.images.push({ id: IMG_1, route_id: ROUTE_A, image_path_base: pathOf(ROUTE_A, 'p1'), uploaded_by: USER_ID, created_at: new Date() });
    const res = await REMOVE(req('/x', 'DELETE'), rp());
    expect((await json(res)).data).toEqual({ id: ROUTE_A, mode: 'hard' });
    expect(w.routes[ROUTE_A]).toBeUndefined();
    expect(w.events.indexOf(`file:delete-gpx:${OLD_GPX}`)).toBeGreaterThan(w.events.indexOf('route:delete'));
    expect(w.events.some((e) => e.includes(pathOf(ROUTE_A, 'p1')))).toBe(true);
  });
});

describe('route photos', () => {
  const photos = (n: number) => Array.from({ length: n }, () => ['photos', new Blob([new Uint8Array(10)])] as [string, Blob]);

  it('editor uploads; the first photo replaces the map as main image; deleting it goes back to the map', async () => {
    const map = pathOf(ROUTE_A, 'map');
    Object.assign(w.routes[ROUTE_A], { map_image_path_base: map, main_image_path_base: map });
    const res = await ADD_IMAGES(multipart(photos(2)), rp());
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data.items).toHaveLength(2);
    expect(data.mainImagePathBase).toBe(data.items[0].pathBase);

    const list = await json(await IMAGES(req('/x'), rp()));
    expect(list.data).toMatchObject({ max: ROUTE_LIMITS.photosMax, canUpload: true, remaining: ROUTE_LIMITS.photosMax - 2 });

    for (const item of data.items) await REMOVE_IMAGE(req('/x', 'DELETE'), rp({ imageId: item.id }));
    expect(w.routes[ROUTE_A].main_image_path_base).toBe(map);
  });

  it('non-editors cannot upload; the limit is checked before processing', async () => {
    as(OTHER_USER_ID);
    let res = await ADD_IMAGES(multipart(photos(1)), rp());
    expect((await json(res)).details).toEqual({ reason: 'not_route_editor' });
    as(USER_ID);
    for (let i = 0; i < ROUTE_LIMITS.photosMax - 1; i++) {
      w.images.push({ id: `f000000${i}-0000-4000-8000-00000000000f`, route_id: ROUTE_A, image_path_base: pathOf(ROUTE_A, `x${i}`), uploaded_by: USER_ID, created_at: new Date() });
    }
    res = await ADD_IMAGES(multipart(photos(2)), rp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'image_limit', max: ROUTE_LIMITS.photosMax, remaining: 1 });
    expect(files.process).not.toHaveBeenCalled();
  });

  it('other people cannot delete someone else’s photo', async () => {
    w.images.push({ id: IMG_1, route_id: ROUTE_A, image_path_base: pathOf(ROUTE_A, 'p1'), uploaded_by: USER_ID, created_at: new Date() });
    as(OTHER_USER_ID);
    const res = await REMOVE_IMAGE(req('/x', 'DELETE'), rp({ imageId: IMG_1 }));
    expect((await json(res)).details).toEqual({ reason: 'not_allowed' });
  });
});

describe('group routes', () => {
  const gp = (routeId = ROUTE_A) => routeParams({ id: R_GROUP, routeId });

  it('only active owner / admins attach; idempotent; limit; route must be visible', async () => {
    w.members[R_GROUP][USER_ID] = { role: 'member', status: 'active' };
    let res = await ATTACH(req('/x', 'POST'), gp());
    expect((await json(res)).details).toEqual({ reason: 'not_group_manager' });

    w.members[R_GROUP][USER_ID] = { role: 'admin', status: 'active' };
    res = await ATTACH(req('/x', 'POST'), gp());
    expect(res.status).toBe(201);
    expect((await json(res)).data).toEqual({ groupId: R_GROUP, routeId: ROUTE_A, attached: true });
    expect((await ATTACH(req('/x', 'POST'), gp())).status).toBe(200);

    w.routes[ROUTE_B] = routeRow({ id: ROUTE_B, slug: 'otra-b0000000', created_by: OTHER_USER_ID, is_published: false });
    res = await ATTACH(req('/x', 'POST'), gp(ROUTE_B));
    expect((await json(res)).details).toEqual({ reason: 'route_not_found' });

    w.routes[ROUTE_B].is_published = true;
    for (let i = 0; i < ROUTE_LIMITS.groupRoutesMax; i++) w.groupRoutes.push({ group_id: R_GROUP, route_id: `x${i}`, created_at: new Date() });
    res = await ATTACH(req('/x', 'POST'), gp(ROUTE_B));
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'group_routes_limit', max: ROUTE_LIMITS.groupRoutesMax });
  });

  it('lists and detaches', async () => {
    w.groupRoutes.push({ group_id: R_GROUP, route_id: ROUTE_A, created_at: new Date() });
    let res = await GROUP_ROUTES(req('/x'), routeParams({ id: R_GROUP }));
    expect((await json(res)).data).toMatchObject({ canManage: false, items: [{ id: ROUTE_A }] });
    w.members[R_GROUP][USER_ID] = { role: 'owner', status: 'active' };
    res = await DETACH(req('/x', 'DELETE'), gp());
    expect((await json(res)).data).toEqual({ groupId: R_GROUP, routeId: ROUTE_A, attached: false });
    expect(w.groupRoutes).toHaveLength(0);
    w.groups[R_GROUP].visibility = 'private';
    delete w.members[R_GROUP][USER_ID];
    expect((await GROUP_ROUTES(req('/x'), routeParams({ id: R_GROUP }))).status).toBe(404);
  });
});

describe('public tier', () => {
  it('lists published routes only, without private filters', async () => {
    expect((await json(await PUBLIC_LIST(new NextRequest('http://localhost/api/public/routes?mine=true')))).details).toEqual({ field: 'mine' });
    const res = await PUBLIC_LIST(new NextRequest('http://localhost/api/public/routes?sport=trail'));
    expect(res.status).toBe(200);
    const [sql, params] = callsWith('route:search')[0];
    expect(sql).toContain('r.is_published');
    expect(params[0]).toBeNull();
  });

  it('detail hides unpublished routes and reduces the creator to a name', async () => {
    const ctx = { params: Promise.resolve({ slug: 'ruta-del-faro-a0000000' }) };
    let res = await PUBLIC_DETAIL(new NextRequest('http://localhost/x'), ctx);
    const { data } = await json(res);
    expect(data).toMatchObject({ id: ROUTE_A, creatorName: 'Owner', images: [] });
    expect(data.createdBy).toBeUndefined();
    expect(data.permissions).toBeUndefined();
    w.routes[ROUTE_A].is_published = false;
    res = await PUBLIC_DETAIL(new NextRequest('http://localhost/x'), { params: Promise.resolve({ slug: 'ruta-del-faro-a0000000' }) });
    expect(res.status).toBe(404);
  });
});

describe('webadmin', () => {
  beforeEach(() => as(THIRD_USER_ID));

  it('lists with status filter', async () => {
    expect((await ADMIN_LIST(req('/api/webadmin/routes?status=gone'), noParams)).status).toBe(400);
    const res = await ADMIN_LIST(req('/api/webadmin/routes?status=published&search=faro'), noParams);
    expect((await json(res)).data).toMatchObject({ total: 1, items: [{ id: ROUTE_A, meetupsCount: 0 }] });
    expect(callsWith('admin-route:list')[0][1][0]).toBe('%faro%');
  });

  it('publishes / unpublishes and edits any route', async () => {
    const res = await ADMIN_PATCH(req('/x', 'PATCH', { isPublished: false, title: 'Moderada' }), rp());
    expect(res.status).toBe(200);
    expect(w.routes[ROUTE_A]).toMatchObject({ is_published: false, title: 'Moderada' });
    expect((await json(res)).data).toMatchObject({ isPublished: false });
    expect((await ADMIN_PATCH(req('/x', 'PATCH', { isPublished: 'no' }), rp())).status).toBe(400);
    expect((await json(await ADMIN_DETAIL(req('/x'), rp()))).data).toMatchObject({ id: ROUTE_A, images: [] });
  });

  it('hard delete only when unreferenced', async () => {
    w.refs[ROUTE_A] = { meetups: 0, series: 1 };
    let res = await ADMIN_DELETE(req('/x', 'DELETE'), rp());
    expect(res.status).toBe(409);
    expect((await json(res)).details).toEqual({ reason: 'route_in_use', meetups: 0, series: 1 });
    w.refs[ROUTE_A] = { meetups: 0, series: 0 };
    res = await ADMIN_DELETE(req('/x', 'DELETE'), rp());
    expect((await json(res)).data).toEqual({ id: ROUTE_A, deleted: true });
    expect(w.routes[ROUTE_A]).toBeUndefined();
  });
});
