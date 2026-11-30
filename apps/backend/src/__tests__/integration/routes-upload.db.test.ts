import { randomUUID } from 'crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * The GPX upload end to end: real handlers, real PostgreSQL (migrations applied), real sharp and
 * real files in temporary FILES_STORAGE_PATH / IMAGES_STORAGE_PATH. Only Supabase is faked.
 * Skipped unless ROUTES_DB_URL is set, e.g. (PowerShell):
 *   $env:ROUTES_DB_URL='postgres://postgres:postgres@localhost:5434/rutamigo_db'; npx vitest run src/__tests__/integration
 * The profile, routes and files it creates are deleted afterwards.
 */
const DB_URL = process.env.ROUTES_DB_URL;
const USER = randomUUID();

const getUser = vi.fn(async () => ({ data: { user: { id: USER } }, error: null }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({ auth: { getUser } }) }));

type Db = typeof import('@/lib/db');
let db: Db;
let filesDir: string;
let imagesDir: string;
const fixture = readFileSync(join(__dirname, '../fixtures/loop.gpx'));
// The same square 0.1° further north: another track, another start.
const shifted = Buffer.from(fixture.toString('utf8').replace(/lat="42\.0/g, 'lat="42.1'));

function multipart(fields: [string, string | Blob][], method: string): NextRequest {
  const form = new FormData();
  for (const [k, v] of fields) {
    if (typeof v === 'string') form.append(k, v);
    else form.append(k, v, 'Vuelta.gpx');
  }
  return new NextRequest('http://localhost/x', { method, body: form, headers: { authorization: 'Bearer t' } });
}
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const listFiles = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name) : [];

describe.skipIf(!DB_URL)('route GPX upload on PostgreSQL', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL;
    filesDir = mkdtempSync(join(tmpdir(), 'ra-files-'));
    imagesDir = mkdtempSync(join(tmpdir(), 'ra-images-'));
    process.env.FILES_STORAGE_PATH = filesDir;
    process.env.IMAGES_STORAGE_PATH = imagesDir;
    db = await import('@/lib/db');
    await db.query(`INSERT INTO profiles (user_id, email, name) VALUES ($1, $2, 'Routes test')`, [USER, `routes-${USER}@example.invalid`]);
  });

  afterAll(async () => {
    if (!db) return;
    await db.query('DELETE FROM routes WHERE created_by = $1', [USER]);
    await db.query('DELETE FROM profiles WHERE user_id = $1', [USER]);
    await db.closeDbPool();
    rmSync(filesDir, { recursive: true, force: true });
    rmSync(imagesDir, { recursive: true, force: true });
  });

  it('upload → stats, polyline and map; re-upload replaces the files; delete removes everything', async () => {
    const { POST } = await import('@/app/api/private/routes/route');
    const { PATCH, DELETE, GET } = await import('@/app/api/private/routes/[id]/route');

    const created = await POST(multipart([['title', 'Vuelta de prueba'], ['sports', 'trail'], ['sports', 'trekking'], ['gpx', new Blob([new Uint8Array(fixture)])]], 'POST'), ctx());
    expect(created.status).toBe(201);
    const route = (await created.json()).data;
    expect(route).toMatchObject({ distanceKm: 3.88, elevationGainM: 50, routeType: 'circular', pointsCount: 41, hasGpx: true });
    expect(route.municipality.provinceName).toBe('Pontevedra');
    expect(route.sports).toEqual([
      { sport: 'trail', estimatedMinutes: 32, estimateIsManual: false },
      { sport: 'trekking', estimatedMinutes: 52, estimateIsManual: false },
    ]);

    const row = (await db.query('SELECT polyline, bbox, points_count, main_image_path_base, map_image_path_base FROM routes WHERE id = $1', [route.id])).rows[0];
    expect(Array.isArray(row.polyline)).toBe(true);
    expect(row.bbox.map(Number)).toEqual([42, -8.7, 42.01, -8.69]);
    expect(row.main_image_path_base).toBe(row.map_image_path_base);
    const firstGpx = listFiles(filesDir);
    const firstImages = listFiles(imagesDir);
    expect(firstGpx).toHaveLength(1);
    expect(firstImages).toHaveLength(4); // the map preview, 4 sizes

    const detail = (await (await GET(new NextRequest('http://localhost/x', { headers: { authorization: 'Bearer t' } }), ctx({ id: route.slug }))).json()).data;
    expect(detail.permissions).toEqual({ canEdit: true, canDelete: true, canUploadImages: true });

    const patched = await PATCH(multipart([['gpx', new Blob([new Uint8Array(shifted)])]], 'PATCH'), ctx({ id: route.id }));
    expect(patched.status).toBe(200);
    const after = (await patched.json()).data;
    expect(after.startLatitude).toBe(42.1);
    expect(after.gpxUrl).not.toBe(route.gpxUrl);
    expect(listFiles(filesDir)).toHaveLength(1);
    expect(listFiles(filesDir)[0]).not.toBe(firstGpx[0]);
    expect(listFiles(imagesDir)).toHaveLength(4);
    expect(listFiles(imagesDir).some((f) => firstImages.includes(f))).toBe(false);

    const removed = await DELETE(new NextRequest('http://localhost/x', { method: 'DELETE', headers: { authorization: 'Bearer t' } }), ctx({ id: route.id }));
    expect((await removed.json()).data).toEqual({ id: route.id, mode: 'hard' });
    expect(listFiles(filesDir)).toHaveLength(0);
    expect(listFiles(imagesDir)).toHaveLength(0);
    expect((await db.query('SELECT 1 FROM routes WHERE id = $1', [route.id])).rowCount).toBe(0);
  });
});
