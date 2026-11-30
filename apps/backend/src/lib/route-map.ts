import sharp from 'sharp';
import { ROUTE_MAP_PALETTE, ROUTE_MAP_SIZE, type RoutePolyline } from '@rutamigo/config';

/**
 * Server-side route preview: the simplified polyline drawn as SVG on a neutral background and
 * rasterised by sharp. No map tiles and no external API (fetching OSM tiles from a server for
 * this would break the OSM tile usage policy); the interactive map in the web uses Leaflet.
 *
 * Projection: Web Mercator, fitted to the box with ROUTE_MAP_SIZE.padding and the same scale on
 * both axes (shapes are not stretched). A faint grid, the track with an Ink halo, a green start
 * dot and a Berry finish dot (one ring when the route is circular). No text, so no fonts are
 * needed in the container. Colours: ROUTE_MAP_PALETTE in @rutamigo/config.
 */

const mercatorY = (lat: number) => {
  const clamped = Math.max(-85, Math.min(85, lat));
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
};
const mercatorX = (lon: number) => (lon * Math.PI) / 180;

/** Pixel coordinates of the polyline inside width × height with padding. */
export function projectPolyline(
  polyline: RoutePolyline,
  { width, height, padding }: { width: number; height: number; padding: number } = ROUTE_MAP_SIZE
): [number, number][] {
  const xs = polyline.map(([, lon]) => mercatorX(lon));
  const ys = polyline.map(([lat]) => mercatorY(lat));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX || 1e-9;
  const spanY = maxY - minY || 1e-9;
  const scale = Math.min((width - 2 * padding) / spanX, (height - 2 * padding) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  return xs.map((x, i) => [
    Math.round((offsetX + (x - minX) * scale) * 10) / 10,
    // SVG y grows downwards, latitude upwards.
    Math.round((height - (offsetY + (ys[i] - minY) * scale)) * 10) / 10,
  ]);
}

/** The SVG document (exported for tests). Only numbers and palette constants go into it. */
export function routeMapSvg(polyline: RoutePolyline, isCircular: boolean): string {
  const { width, height } = ROUTE_MAP_SIZE;
  const c = ROUTE_MAP_PALETTE;
  const pts = projectPolyline(polyline);
  const path = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
  const [sx, sy] = pts[0];
  const [ex, ey] = pts[pts.length - 1];
  const grid: string[] = [];
  for (let x = 60; x < width; x += 60) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}"/>`);
  for (let y = 60; y < height; y += 60) grid.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}"/>`);
  const markers = isCircular
    ? `<circle cx="${sx}" cy="${sy}" r="16" fill="${c.start}" stroke="${c.finish}" stroke-width="6"/>`
    : `<circle cx="${ex}" cy="${ey}" r="14" fill="${c.finish}" stroke="${c.markerStroke}" stroke-width="5"/>` +
      `<circle cx="${sx}" cy="${sy}" r="14" fill="${c.start}" stroke="${c.markerStroke}" stroke-width="5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="${c.background}"/>
<g stroke="${c.grid}" stroke-width="2">${grid.join('')}</g>
<path d="${path}" fill="none" stroke="${c.halo}" stroke-opacity="0.25" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
<path d="${path}" fill="none" stroke="${c.track}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
${markers}
</svg>`;
}

/** PNG of the route preview; null when there is nothing to draw (< 2 points). */
export async function renderRouteMap(polyline: RoutePolyline | null, isCircular: boolean): Promise<Buffer | null> {
  if (!polyline || polyline.length < 2) return null;
  return sharp(Buffer.from(routeMapSvg(polyline, isCircular))).png({ compressionLevel: 6 }).toBuffer();
}
