import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ROUTE_ESTIMATE_RULES,
  ROUTE_LIMITS,
  ROUTE_MAP_PALETTE,
  ROUTE_MAP_SIZE,
  ROUTE_TERRAINS,
  estimateMinutes,
  formatRouteMinutes,
  isRouteSlug,
  parseRoutePayload,
  slugifyRouteTitle,
  SPORT_SLUGS,
} from '@rutamigo/config';
import { query } from '@/lib/db';
import { analyseGpx } from '@/lib/gpx';
import { processAndSaveImage } from '@/lib/local-images';
import { nearestMunicipality } from '@/lib/municipalities';
import { projectPolyline, renderRouteMap, routeMapSvg } from '@/lib/route-map';
import { resolveSportRows } from '@/lib/route-write';
import { municipalityRow } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));
const mockedQuery = vi.mocked(query);

const fixture = readFileSync(join(__dirname, '../../fixtures/loop.gpx'));

describe('estimateMinutes (config)', () => {
  it('applies flat pace plus climbing per sport', () => {
    expect(estimateMinutes('running', 10, 0)).toBe(60);
    expect(estimateMinutes('running', 10, 200)).toBe(62);
    expect(estimateMinutes('trail', 20, 1000)).toBe(210);
    // Naismith: 5 km/h + 1 h per 600 m.
    expect(estimateMinutes('trekking', 15, 600)).toBe(240);
    expect(estimateMinutes('cycling', 60, 0)).toBe(180);
    expect(estimateMinutes('trail', null, 500)).toBeNull();
    expect(estimateMinutes('trail', 0, 500)).toBeNull();
    expect(estimateMinutes('running', 0.01, 0)).toBe(1);
    expect(Object.keys(ROUTE_ESTIMATE_RULES).sort()).toEqual([...SPORT_SLUGS].sort());
  });

  it('formats minutes and slugs', () => {
    expect(formatRouteMinutes(45)).toBe('45 min');
    expect(formatRouteMinutes(125)).toBe('2 h 05');
    expect(slugifyRouteTitle('Subida al Monte Galiñeiro')).toBe('subida-al-monte-galineiro');
    expect(slugifyRouteTitle('¡¡!!')).toBe('route');
    expect(isRouteSlug('subida-al-monte-1a2b3c4d')).toBe(true);
    expect(isRouteSlug('../etc')).toBe(false);
  });

  it('terrain list matches the database CHECK', () => {
    const migration = readFileSync(join(__dirname, '../../../../migrations/1800100000000_groups-and-routes.mjs'), 'utf8');
    for (const t of ROUTE_TERRAINS) expect(migration).toContain(`'${t}'`);
  });
});

describe('parseRoutePayload (config)', () => {
  const manual = { title: 'Ruta del faro', sports: ['trail'], municipalityId: '36057', distanceKm: '12,5' };

  it('accepts a manual route, numbers as strings and lists as JSON / comma lists', () => {
    const r = parseRoutePayload({ ...manual, terrain: 'trail,rock', estimatedMinutes: '{"trail":90}' }, { mode: 'create', hasGpx: false });
    expect(r).toEqual({
      ok: true,
      value: {
        title: 'Ruta del faro',
        sports: ['trail'],
        municipalityId: '36057',
        distanceKm: 12.5,
        terrain: ['trail', 'rock'],
        estimatedMinutes: { trail: 90 },
      },
    });
    expect(parseRoutePayload({ ...manual, sports: '["trail","trekking"]' }, { mode: 'create', hasGpx: false })).toMatchObject({
      ok: true,
      value: { sports: ['trail', 'trekking'] },
    });
  });

  it('400 codes per field', () => {
    const cases: [Record<string, unknown>, boolean, string, string][] = [
      [{ ...manual, title: 'ab' }, false, 'title', 'too_short'],
      [{ ...manual, title: undefined }, false, 'title', 'required'],
      [{ ...manual, sports: [] }, false, 'sports', 'required'],
      [{ ...manual, sports: ['swimming'] }, false, 'sports', 'invalid'],
      [{ ...manual, sports: ['trail', 'trail'] }, false, 'sports', 'duplicate'],
      [{ ...manual, sports: ['trail', 'running', 'trekking', 'cycling', 'trail'] }, false, 'sports', 'too_many'],
      [{ ...manual, terrain: ['lava'] }, false, 'terrain', 'invalid'],
      [{ ...manual, difficulty: 'pro' }, false, 'difficulty', 'invalid'],
      [{ ...manual, routeType: 'loop' }, false, 'routeType', 'invalid'],
      [{ ...manual, url: 'javascript:alert(1)' }, false, 'url', 'invalid'],
      [{ ...manual, municipalityId: undefined }, false, 'municipalityId', 'required'],
      [{ ...manual, distanceKm: undefined }, false, 'distanceKm', 'required'],
      [{ ...manual, distanceKm: 5000 }, false, 'distanceKm', 'too_many'],
      [{ ...manual, elevationGainM: -3 }, false, 'elevationGainM', 'invalid'],
      [{ ...manual, startLatitude: 42 }, false, 'startLongitude', 'required'],
      [{ ...manual, estimatedMinutes: { swimming: 3 } }, false, 'estimatedMinutes', 'invalid'],
      [{ ...manual, estimatedMinutes: { trail: 0 } }, false, 'estimatedMinutes', 'invalid'],
      [{ title: 'Con GPX', sports: ['trail'], distanceKm: 3 }, true, 'distanceKm', 'not_applicable'],
    ];
    for (const [body, hasGpx, field, code] of cases) {
      const r = parseRoutePayload(body, { mode: 'create', hasGpx });
      expect(r.ok).toBe(false);
      expect(r).toMatchObject({ field, code });
    }
  });

  it('a GPX route needs neither town nor distance; update reads only what is sent', () => {
    expect(parseRoutePayload({ title: 'Con GPX', sports: ['trail'] }, { mode: 'create', hasGpx: true }).ok).toBe(true);
    expect(parseRoutePayload({ difficulty: '' }, { mode: 'update', hasGpx: true })).toEqual({ ok: true, value: { difficulty: null } });
    expect(parseRoutePayload({ municipalityId: '' }, { mode: 'update', hasGpx: false })).toMatchObject({ code: 'required' });
  });
});

describe('resolveSportRows', () => {
  it('typed minutes become manual, null goes back to automatic, manual ones survive new stats', () => {
    const current = [
      { sport: 'trail' as const, estimated_minutes: 200, estimate_is_manual: true },
      { sport: 'running' as const, estimated_minutes: 50, estimate_is_manual: false },
    ];
    expect(resolveSportRows(['trail', 'running', 'trekking'], current, undefined, 10, 0)).toEqual([
      { sport: 'trail', estimated_minutes: 200, estimate_is_manual: true },
      { sport: 'running', estimated_minutes: 60, estimate_is_manual: false },
      { sport: 'trekking', estimated_minutes: 120, estimate_is_manual: false },
    ]);
    expect(resolveSportRows(['trail'], current, { trail: null }, 10, 0)).toEqual([
      { sport: 'trail', estimated_minutes: 75, estimate_is_manual: false },
    ]);
    expect(resolveSportRows(['running'], current, { running: 42 }, 10, 0)).toEqual([
      { sport: 'running', estimated_minutes: 42, estimate_is_manual: true },
    ]);
  });
});

describe('nearestMunicipality', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('prefilters with a bounding box and returns the nearest centre', async () => {
    mockedQuery.mockResolvedValue({
      rows: [
        municipalityRow({ id: '36038', name: 'Pontevedra', latitude: '42.431', longitude: '-8.644' }),
        municipalityRow(),
      ],
    } as never);
    const m = await nearestMunicipality(42.24, -8.72, 30);
    expect(m?.id).toBe('36057');
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toContain('latitude BETWEEN $1 AND $2');
    expect(params).toHaveLength(4);
    expect((params as number[])[0]).toBeLessThan(42.24);
  });

  it('null when nothing is within the radius, or for bad coordinates', async () => {
    mockedQuery.mockResolvedValue({ rows: [municipalityRow({ latitude: '43.5', longitude: '-8.7' })] } as never);
    expect(await nearestMunicipality(42.24, -8.72, 30)).toBeNull();
    expect(await nearestMunicipality(Number.NaN, -8, 30)).toBeNull();
  });
});

describe('route map preview (real sharp)', () => {
  let dir: string;
  const ROUTE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ra-route-map-'));
    process.env.IMAGES_STORAGE_PATH = dir;
  });
  afterAll(() => {
    delete process.env.IMAGES_STORAGE_PATH;
    rmSync(dir, { recursive: true, force: true });
  });

  it('projects inside the padding, keeping the aspect', () => {
    const pts = projectPolyline([
      [42, -8.7],
      [42.01, -8.69],
    ]);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(ROUTE_MAP_SIZE.padding - 0.1);
      expect(x).toBeLessThanOrEqual(ROUTE_MAP_SIZE.width - ROUTE_MAP_SIZE.padding + 0.1);
      expect(y).toBeGreaterThanOrEqual(ROUTE_MAP_SIZE.padding - 0.1);
      expect(y).toBeLessThanOrEqual(ROUTE_MAP_SIZE.height - ROUTE_MAP_SIZE.padding + 0.1);
    }
    expect(pts[0][1]).toBeGreaterThan(pts[1][1]); // north is up
  });

  it('draws only palette colours and numbers', () => {
    const svg = routeMapSvg(analyseGpx(fixture).polyline, true);
    const colours = new Set(svg.match(/#[0-9a-f]{6}/gi));
    expect([...colours].every((c) => (Object.values(ROUTE_MAP_PALETTE) as string[]).includes(c))).toBe(true);
    expect(svg).not.toMatch(/<text|href|<image/);
  });

  it('renders a PNG that local-images stores in the routes folder', async () => {
    const a = analyseGpx(fixture);
    const png = await renderRouteMap(a.polyline, a.isCircular);
    expect(png).not.toBeNull();
    const meta = await sharp(png!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['png', ROUTE_MAP_SIZE.width, ROUTE_MAP_SIZE.height]);
    const pathBase = await processAndSaveImage(png!, 'routes', ROUTE);
    expect(pathBase.startsWith(`routes/${ROUTE}/`)).toBe(true);
    expect(existsSync(join(dir, `${pathBase}_1200.webp`)) || existsSync(join(dir, `${pathBase}_1440.webp`))).toBe(true);
    expect(existsSync(join(dir, `${pathBase}_200.webp`))).toBe(true);
    expect(await renderRouteMap(null, false)).toBeNull();
    expect(await renderRouteMap([[42, -8]], false)).toBeNull();
  });

  it('limits are consistent', () => {
    expect(ROUTE_LIMITS.polylineMaxPoints).toBeLessThan(ROUTE_LIMITS.gpxMaxPoints);
  });
});
