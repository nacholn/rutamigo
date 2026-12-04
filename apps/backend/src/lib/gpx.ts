import {
  ROUTE_LIMITS,
  haversineKm,
  type RouteBoundingBox,
  type RoutePolyline,
} from '@rutamigo/config';
import { FileValidationError, validateGpx } from './local-files';

/**
 * GPX parsing and route stats. Pure (no I/O): the upload route calls `analyseGpx(buffer)`.
 *
 * Parser: a single linear tokenizer pass over the tags we need (`trkseg`, `trkpt`, `rtept`,
 * `ele`), never a general XML parser, so:
 * - a DOCTYPE or ENTITY declaration is refused outright (no XXE, no billion laughs: nothing is
 *   ever expanded);
 * - comments and CDATA are removed first (a commented-out point is not read);
 * - each tag match is bounded (`[^>]{0,1000}`), so a malformed file cannot make it quadratic;
 * - at most ROUTE_LIMITS.gpxMaxPoints points (more → 400 gpx_too_many_points), after the 10 MB
 *   size check of validateGpx.
 * Track points win over route points (a file with both is a recorded track plus its plan);
 * waypoints are never part of the path.
 */

export interface GpxPoint {
  lat: number;
  lon: number;
  ele: number | null;
  /** First point of a `<trkseg>`: no distance / climb from the previous point. */
  segmentStart: boolean;
}

export interface GpxAnalysis {
  pointsCount: number;
  distanceKm: number;
  elevationGainM: number | null;
  elevationLossM: number | null;
  maxAltitudeM: number | null;
  minAltitudeM: number | null;
  start: { latitude: number; longitude: number };
  end: { latitude: number; longitude: number };
  bbox: RouteBoundingBox;
  isCircular: boolean;
  polyline: RoutePolyline;
}

const FORBIDDEN_RE = /<!\s*(DOCTYPE|ENTITY)/i;
const TAG_RE = /<(\/?)(?:[A-Za-z_][\w.-]{0,40}:)?(trkseg|trkpt|rtept|ele)\b([^>]{0,1000})>/g;
const ATTR_RE = (name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])([^"']{0,40})\\1`);
const LAT_RE = ATTR_RE('lat');
const LON_RE = ATTR_RE('lon');

/**
 * Removes every `open … close` block with indexOf (linear: an unclosed block runs to the end of
 * the file, instead of a lazy regex rescanning the rest of the file from every opener).
 */
export function stripBlocks(xml: string, open: string, close: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const start = xml.indexOf(open, from);
    if (start === -1) return out + xml.slice(from);
    out += xml.slice(from, start);
    const end = xml.indexOf(close, start + open.length);
    if (end === -1) return out;
    from = end + close.length;
  }
}

const invalid = (message = 'The file is not a GPX track') => new FileValidationError(message, 'invalid_file');

function readCoordinate(attrs: string, re: RegExp, limit: number): number | null {
  const m = re.exec(attrs);
  if (!m) return null;
  const n = Number(m[2].trim());
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

function readElevation(text: string): number | null {
  const n = Number(text.trim());
  return text.trim() !== '' && Number.isFinite(n) && n >= ROUTE_LIMITS.minAltitudeM && n <= ROUTE_LIMITS.maxAltitudeM
    ? n
    : null;
}

/**
 * The points of the track (or of the route when there is no track). Throws FileValidationError:
 * invalid_file (not GPX, DOCTYPE / ENTITY), gpx_no_points (< 2 valid points) or
 * gpx_too_many_points. Points with invalid coordinates are skipped.
 */
export function parseGpx(buffer: Buffer, maxPoints: number = ROUTE_LIMITS.gpxMaxPoints): GpxPoint[] {
  validateGpx(buffer);
  const raw = buffer.toString('utf8');
  if (FORBIDDEN_RE.test(raw)) throw invalid('DOCTYPE and ENTITY declarations are not allowed');
  const xml = stripBlocks(stripBlocks(raw, '<!--', '-->'), '<![CDATA[', ']]>');

  const lists: Record<'trkpt' | 'rtept', GpxPoint[]> = { trkpt: [], rtept: [] };
  let open: { kind: 'trkpt' | 'rtept'; point: GpxPoint | null } | null = null;
  let newSegment = true;
  let seen = 0;

  TAG_RE.lastIndex = 0;
  for (let m = TAG_RE.exec(xml); m; m = TAG_RE.exec(xml)) {
    const closing = m[1] === '/';
    const name = m[2] as 'trkseg' | 'trkpt' | 'rtept' | 'ele';
    const attrs = m[3];
    const selfClosing = attrs.trimEnd().endsWith('/');

    if (name === 'trkseg') {
      if (!closing) newSegment = true;
      continue;
    }
    if (name === 'ele') {
      if (closing || selfClosing || !open?.point) continue;
      const end = xml.indexOf('<', TAG_RE.lastIndex);
      const text = xml.slice(TAG_RE.lastIndex, end === -1 ? undefined : Math.min(end, TAG_RE.lastIndex + 64));
      open.point.ele = readElevation(text);
      continue;
    }
    if (closing) {
      if (open && open.kind === name) open = null;
      continue;
    }

    seen += 1;
    if (seen > maxPoints) {
      throw new FileValidationError(`The GPX has more than ${maxPoints} points`, 'gpx_too_many_points');
    }
    const lat = readCoordinate(attrs, LAT_RE, 90);
    const lon = readCoordinate(attrs, LON_RE, 180);
    let point: GpxPoint | null = null;
    if (lat !== null && lon !== null) {
      point = { lat, lon, ele: null, segmentStart: name === 'trkpt' ? newSegment : lists.rtept.length === 0 };
      lists[name].push(point);
      if (name === 'trkpt') newSegment = false;
    }
    open = selfClosing ? null : { kind: name, point };
  }

  const points = lists.trkpt.length > 0 ? lists.trkpt : lists.rtept;
  if (points.length < 2) {
    throw new FileValidationError('The GPX has no track or route points', 'gpx_no_points');
  }
  points[0].segmentStart = true;
  return points;
}

// ── Stats ─────────────────────────────────────────────────────────────────────

const km = (a: GpxPoint, b: GpxPoint) => haversineKm({ latitude: a.lat, longitude: a.lon }, { latitude: b.lat, longitude: b.lon });

/** Sum of haversine distances inside each segment, in km with 2 decimals. */
export function trackDistanceKm(points: GpxPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) if (!points[i].segmentStart) total += km(points[i - 1], points[i]);
  return Math.round(total * 100) / 100;
}

/**
 * Gain / loss with a hysteresis threshold: the reference elevation only moves (and the change
 * only counts) once the track has climbed or dropped at least `thresholdM` from it, so GPS
 * jitter of ±1–2 m does not add up. Each segment starts a new reference. Null without elevations.
 */
export function elevationChange(
  points: GpxPoint[],
  thresholdM: number = ROUTE_LIMITS.elevationThresholdM
): { gain: number; loss: number } | null {
  let gain = 0;
  let loss = 0;
  let ref: number | null = null;
  let any = false;
  for (const p of points) {
    if (p.segmentStart) ref = null;
    if (p.ele === null) continue;
    any = true;
    if (ref === null) {
      ref = p.ele;
      continue;
    }
    const delta = p.ele - ref;
    if (Math.abs(delta) >= thresholdM) {
      if (delta > 0) gain += delta;
      else loss -= delta;
      ref = p.ele;
    }
  }
  return any ? { gain: Math.round(gain), loss: Math.round(loss) } : null;
}

/** Meters per degree, for a local equirectangular projection around `lat0`. */
const M_PER_DEG = 111_320;

/**
 * Douglas–Peucker (iterative, no recursion) on a local metric projection. Keeps the first and
 * last points; returns the kept indexes in order.
 */
export function douglasPeucker(points: { lat: number; lon: number }[], epsilonM: number): number[] {
  const n = points.length;
  if (n <= 2) return points.map((_, i) => i);
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / n;
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const xs = points.map((p) => p.lon * kx);
  const ys = points.map((p) => p.lat * M_PER_DEG);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop() as [number, number];
    const dx = xs[b] - xs[a];
    const dy = ys[b] - ys[a];
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      let d: number;
      if (len2 === 0) {
        d = Math.hypot(xs[i] - xs[a], ys[i] - ys[a]);
      } else {
        d = Math.abs(dy * xs[i] - dx * ys[i] + xs[b] * ys[a] - ys[b] * xs[a]) / Math.sqrt(len2);
      }
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > epsilonM) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

/** Evenly spread indexes (first and last kept). */
function sampleEvenly(indexes: number[], max: number): number[] {
  if (indexes.length <= max) return indexes;
  const step = (indexes.length - 1) / (max - 1);
  const out = new Set<number>();
  for (let i = 0; i < max; i++) out.add(indexes[Math.round(i * step)]);
  return [...out].sort((x, y) => x - y);
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * At most `maxPoints` points following the shape: Douglas–Peucker with a tolerance that starts
 * at 2 m and doubles until it fits (≤ 16 rounds), then even sampling as a last resort.
 */
export function simplifyTrack(points: { lat: number; lon: number }[], maxPoints: number = ROUTE_LIMITS.polylineMaxPoints): RoutePolyline {
  let kept = points.map((_, i) => i);
  if (points.length > maxPoints) {
    let epsilon = 2;
    for (let round = 0; round < 16; round++) {
      kept = douglasPeucker(points, epsilon);
      if (kept.length <= maxPoints) break;
      epsilon *= 2;
    }
    kept = sampleEvenly(kept, maxPoints);
  }
  return kept.map((i) => [round5(points[i].lat), round5(points[i].lon)]);
}

/** Every stat the route stores, from the points of parseGpx. */
export function analysePoints(points: GpxPoint[]): GpxAnalysis {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minEle = Infinity;
  let maxEle = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon);
    maxLon = Math.max(maxLon, p.lon);
    if (p.ele !== null) {
      minEle = Math.min(minEle, p.ele);
      maxEle = Math.max(maxEle, p.ele);
    }
  }
  const first = points[0];
  const last = points[points.length - 1];
  const elevation = elevationChange(points);
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
  return {
    pointsCount: points.length,
    distanceKm: trackDistanceKm(points),
    elevationGainM: elevation?.gain ?? null,
    elevationLossM: elevation?.loss ?? null,
    maxAltitudeM: Number.isFinite(maxEle) ? Math.round(maxEle) : null,
    minAltitudeM: Number.isFinite(minEle) ? Math.round(minEle) : null,
    start: { latitude: r6(first.lat), longitude: r6(first.lon) },
    end: { latitude: r6(last.lat), longitude: r6(last.lon) },
    bbox: { minLatitude: r6(minLat), minLongitude: r6(minLon), maxLatitude: r6(maxLat), maxLongitude: r6(maxLon) },
    isCircular: km(first, last) * 1000 < ROUTE_LIMITS.loopThresholdM,
    polyline: simplifyTrack(points),
  };
}

/**
 * Parses and analyses a GPX. Throws FileValidationError for anything the user must fix
 * (also a zero-length track, or one longer than ROUTE_LIMITS.maxDistanceKm).
 */
export function analyseGpx(buffer: Buffer): GpxAnalysis {
  const analysis = analysePoints(parseGpx(buffer));
  if (analysis.distanceKm <= 0) throw new FileValidationError('The GPX track has no length', 'gpx_no_points');
  if (analysis.distanceKm > ROUTE_LIMITS.maxDistanceKm) throw invalid('The GPX track is too long');
  if ((analysis.elevationGainM ?? 0) > ROUTE_LIMITS.maxElevationM) throw invalid('The GPX elevation is not plausible');
  return analysis;
}

/** A safe display name for the uploaded file: base name, printable, ends in .gpx. */
export function sanitizeGpxName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const base = name.split(/[\\/]/).pop() ?? '';
  const clean = base
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.gpx$/i, '')
    .slice(0, ROUTE_LIMITS.originalNameMax - 4)
    .trim();
  return clean ? `${clean}.gpx` : null;
}

const escapeXml = (text: string) =>
  text.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

/**
 * A GPX 1.1 file with one track segment from `[lat, lon, ele?]` points (the JSON import writes
 * its tracks this way, so they go through the same parser, stats and storage as an upload).
 */
export function buildGpx(points: ReadonlyArray<readonly number[]>, name: string): Buffer {
  const trkpts = points
    .map(([lat, lon, ele]) =>
      ele === undefined ? `<trkpt lat="${lat}" lon="${lon}"/>` : `<trkpt lat="${lat}" lon="${lon}"><ele>${ele}</ele></trkpt>`
    )
    .join('\n      ');
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Rutamigo" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
      ${trkpts}
    </trkseg>
  </trk>
</gpx>
`,
    'utf8'
  );
}
