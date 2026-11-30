import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { ROUTE_LIMITS, haversineKm } from '@rutamigo/config';
import {
  analyseGpx,
  analysePoints,
  douglasPeucker,
  elevationChange,
  parseGpx,
  sanitizeGpxName,
  simplifyTrack,
  stripBlocks,
  trackDistanceKm,
  type GpxPoint,
} from '@/lib/gpx';
import { FileValidationError } from '@/lib/local-files';

const fixture = readFileSync(join(__dirname, '../../fixtures/loop.gpx'));

const gpx = (inner: string, head = '<?xml version="1.0"?>') =>
  Buffer.from(`${head}\n<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${inner}</gpx>`);
const trk = (pts: [number, number, number?][]) =>
  `<trk><trkseg>${pts
    .map(([lat, lon, ele]) => `<trkpt lat="${lat}" lon="${lon}">${ele === undefined ? '' : `<ele>${ele}</ele>`}</trkpt>`)
    .join('')}</trkseg></trk>`;

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    return error instanceof FileValidationError ? error.code : 'other';
  }
}

describe('parseGpx', () => {
  it('reads the track points of the fixture, ignoring waypoints and comments', () => {
    const points = parseGpx(fixture);
    expect(points).toHaveLength(41);
    expect(points[0]).toEqual({ lat: 42, lon: -8.7, ele: 100, segmentStart: true });
    expect(points.some((p) => p.lat === 50 || p.lat === 43)).toBe(false);
  });

  it('falls back to route points (rte) when there is no track', () => {
    const points = parseGpx(gpx('<rte><rtept lat="42.0" lon="-8.7"/><rtept lat=\'42.01\' lon=\'-8.7\'/></rte>'));
    expect(points.map((p) => [p.lat, p.lon])).toEqual([
      [42, -8.7],
      [42.01, -8.7],
    ]);
  });

  it('prefers the track when the file has both', () => {
    const file = gpx(`<rte><rtept lat="1" lon="1"/><rtept lat="1.1" lon="1"/></rte>${trk([[42, -8, 1], [42.1, -8, 2], [42.2, -8, 3]])}`);
    expect(parseGpx(file)).toHaveLength(3);
  });

  it('accepts points without elevation and namespace prefixes', () => {
    const file = Buffer.from(
      '<?xml version="1.0"?><gpx xmlns:g="http://www.topografix.com/GPX/1/1"><g:trk><g:trkseg>' +
        '<g:trkpt lat="42" lon="-8"></g:trkpt><g:trkpt lat="42.01" lon="-8"><g:ele>12.5</g:ele></g:trkpt>' +
        '</g:trkseg></g:trk></gpx>'
    );
    const points = parseGpx(file);
    expect(points.map((p) => p.ele)).toEqual([null, 12.5]);
  });

  it('marks the first point of every segment', () => {
    const file = gpx('<trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="1.01" lon="1"/></trkseg>' +
      '<trkseg><trkpt lat="2" lon="2"/><trkpt lat="2.01" lon="2"/></trkseg></trk>');
    expect(parseGpx(file).map((p) => p.segmentStart)).toEqual([true, false, true, false]);
  });

  it('skips points with invalid coordinates and implausible elevations', () => {
    const file = gpx(trk([[42, -8, 10], [95, -8, 10], [42.01, -8, 99999], [42.02, -8, 20]]));
    const points = parseGpx(file);
    expect(points.map((p) => p.lat)).toEqual([42, 42.01, 42.02]);
    expect(points[1].ele).toBeNull();
  });

  it('refuses DOCTYPE and ENTITY declarations (XXE, billion laughs)', () => {
    const xxe = Buffer.from(
      '<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><gpx>' +
        trk([[42, -8, 1], [42.1, -8, 2]]) +
        '&xxe;</gpx>'
    );
    expect(codeOf(() => parseGpx(xxe))).toBe('invalid_file');
    const lol = Buffer.from(`<?xml version="1.0"?>\n<gpx><!ENTITY lol "lol">${trk([[1, 1], [2, 2]])}</gpx>`);
    expect(codeOf(() => parseGpx(lol))).toBe('invalid_file');
  });

  it('refuses what is not GPX, an empty track and too many points', () => {
    expect(codeOf(() => parseGpx(Buffer.from('<html><body>hi</body></html>')))).toBe('invalid_file');
    expect(codeOf(() => parseGpx(Buffer.alloc(0)))).toBe('required');
    expect(codeOf(() => parseGpx(gpx('<trk><trkseg><trkpt lat="1" lon="1"/></trkseg></trk>')))).toBe('gpx_no_points');
    const many = Array.from({ length: 11 }, (_, i) => [42 + i * 0.001, -8] as [number, number]);
    expect(codeOf(() => parseGpx(gpx(trk(many)), 10))).toBe('gpx_too_many_points');
    expect(parseGpx(gpx(trk(many)), 11)).toHaveLength(11);
  });

  it('stays linear on unclosed comments and tags', () => {
    const evil = Buffer.from(`<?xml version="1.0"?><gpx>${'<trkpt lat="1" '.repeat(20000)}${'<!--'.repeat(20000)}</gpx>`);
    const started = Date.now();
    expect(codeOf(() => parseGpx(evil))).toBe('gpx_no_points');
    expect(Date.now() - started).toBeLessThan(2000);
    expect(stripBlocks('a<!--x-->b<!--y', '<!--', '-->')).toBe('ab');
  });
});

describe('stats', () => {
  it('computes the fixture: distance, elevation, altitudes, bbox and loop', () => {
    const a = analyseGpx(fixture);
    // Square of 0.01° × 0.01° at 42° N: 2 × 1.112 km north–south + 2 × 0.826 km east–west.
    const expected =
      2 * haversineKm({ latitude: 42, longitude: -8.7 }, { latitude: 42.01, longitude: -8.7 }) +
      haversineKm({ latitude: 42.01, longitude: -8.7 }, { latitude: 42.01, longitude: -8.69 }) +
      haversineKm({ latitude: 42, longitude: -8.69 }, { latitude: 42, longitude: -8.7 });
    expect(a.distanceKm).toBeCloseTo(expected, 2);
    expect(a.distanceKm).toBe(3.88);
    expect(a.elevationGainM).toBe(50); // the ±1 m jitter on top is ignored
    expect(a.elevationLossM).toBe(50);
    expect(a.maxAltitudeM).toBe(151);
    expect(a.minAltitudeM).toBe(100);
    expect(a.bbox).toEqual({ minLatitude: 42, minLongitude: -8.7, maxLatitude: 42.01, maxLongitude: -8.69 });
    expect(a.start).toEqual({ latitude: 42, longitude: -8.7 });
    expect(a.isCircular).toBe(true);
    expect(a.pointsCount).toBe(41);
  });

  it('detects point-to-point tracks', () => {
    const a = analyseGpx(gpx(trk([[42, -8, 1], [42.01, -8, 2], [42.02, -8, 3]])));
    expect(a.isCircular).toBe(false);
    expect(a.distanceKm).toBe(2.22);
    expect(a.end).toEqual({ latitude: 42.02, longitude: -8 });
  });

  it('does not add the jump between segments', () => {
    const points: GpxPoint[] = [
      { lat: 42, lon: -8, ele: null, segmentStart: true },
      { lat: 42.01, lon: -8, ele: null, segmentStart: false },
      { lat: 43, lon: -8, ele: null, segmentStart: true },
      { lat: 43.01, lon: -8, ele: null, segmentStart: false },
    ];
    expect(trackDistanceKm(points)).toBe(2.22);
  });

  it('elevation: threshold hysteresis, null without elevations', () => {
    const p = (ele: number | null): GpxPoint => ({ lat: 0, lon: 0, ele, segmentStart: false });
    expect(elevationChange([p(100), p(102), p(104), p(102), p(110)])).toEqual({ gain: 10, loss: 0 });
    expect(elevationChange([p(100), p(104), p(101), p(110)])).toEqual({ gain: 13, loss: 3 });
    expect(elevationChange([p(100), p(101), p(100), p(101)])).toEqual({ gain: 0, loss: 0 });
    expect(elevationChange([p(100), p(90)], 3)).toEqual({ gain: 0, loss: 10 });
    expect(elevationChange([p(null), p(null)])).toBeNull();
    const noEle = analyseGpx(gpx(trk([[42, -8], [42.01, -8]])));
    expect([noEle.elevationGainM, noEle.maxAltitudeM]).toEqual([null, null]);
  });

  it('refuses a track with no length', () => {
    expect(codeOf(() => analyseGpx(gpx(trk([[42, -8], [42, -8]]))))).toBe('gpx_no_points');
  });
});

describe('simplification', () => {
  // A wide S-curve (≈ 1.6 km amplitude) with 5 m of zigzag noise on top.
  const zigzag = Array.from({ length: 5000 }, (_, i) => ({
    lat: 42 + i * 0.0001,
    lon: -8 + 0.02 * Math.sin(i / 400) + (i % 2) * 0.00006,
  }));

  it('keeps first and last, stays within the bound', () => {
    const line = simplifyTrack(zigzag, ROUTE_LIMITS.polylineMaxPoints);
    expect(line.length).toBeLessThanOrEqual(ROUTE_LIMITS.polylineMaxPoints);
    expect(line.length).toBeGreaterThan(2);
    expect(line[0]).toEqual([42, -8]);
    const last = zigzag[zigzag.length - 1];
    expect(line[line.length - 1]).toEqual([Math.round(last.lat * 1e5) / 1e5, Math.round(last.lon * 1e5) / 1e5]);
  });

  it('removes collinear points and leaves small tracks alone', () => {
    const straight = Array.from({ length: 100 }, (_, i) => ({ lat: 42 + i * 0.001, lon: -8 }));
    expect(douglasPeucker(straight, 1)).toEqual([0, 99]);
    expect(simplifyTrack(straight.slice(0, 3))).toHaveLength(3);
  });

  it('analysePoints caps the stored polyline', () => {
    const points = zigzag.map((p, i) => ({ ...p, ele: 100, segmentStart: i === 0 }));
    expect(analysePoints(points).polyline.length).toBeLessThanOrEqual(ROUTE_LIMITS.polylineMaxPoints);
  });
});

describe('sanitizeGpxName', () => {
  it('keeps a safe base name ending in .gpx', () => {
    expect(sanitizeGpxName('C:\\fakepath\\Ruta del Faro.GPX')).toBe('Ruta del Faro.gpx');
    expect(sanitizeGpxName('../../etc/passwd')).toBe('passwd.gpx');
    expect(sanitizeGpxName('<script>.gpx')).toBe('script.gpx');
    expect(sanitizeGpxName('')).toBeNull();
    expect(sanitizeGpxName(42)).toBeNull();
    expect((sanitizeGpxName(`${'a'.repeat(300)}.gpx`) ?? '').length).toBeLessThanOrEqual(ROUTE_LIMITS.originalNameMax);
  });
});
