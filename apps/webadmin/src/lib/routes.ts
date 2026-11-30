import {
  MEETUP_MAX_ESTIMATED_MINUTES,
  ROUTE_LIMITS,
  SPORT_SLUGS,
  type AdminRoute,
  type AdminRouteDetail,
  type AdminRouteStatus,
  type RouteDifficulty,
  type RouteErrorCode,
  type RouteField,
  type RouteTerrain,
  type RouteType,
  type SportSlug,
} from '@rutamigo/config';

/**
 * Routes moderation (block 12): labels, list query, the edit form and its diff, and the
 * Spanish messages for the backend's `{ field, code }` errors. See docs/features/FEATURE_ROUTES.md.
 */

export const ROUTES_PAGE_SIZE = 25;

// ── Labels (Spanish only) ──────────────────────────────────────────────────────

export const ROUTE_STATUS_LABEL: Record<AdminRouteStatus, string> = {
  all: 'Todas',
  published: 'Publicadas',
  unpublished: 'No publicadas',
  deleted: 'Borradas',
};

export const ROUTE_TERRAIN_LABEL: Record<RouteTerrain, string> = {
  asphalt: 'Asfalto',
  dirt_track: 'Pista',
  trail: 'Sendero',
  technical: 'Técnico',
  rock: 'Roca',
  snow: 'Nieve',
  sand: 'Arena',
  mixed: 'Mixto',
};

export const ROUTE_TYPE_LABEL: Record<RouteType, string> = {
  circular: 'Circular',
  point_to_point: 'Lineal',
  out_and_back: 'Ida y vuelta',
};

/** What a route's state chip says. */
export function routeStatusOf(r: Pick<AdminRoute, 'deletedAt' | 'isPublished'>): {
  label: string;
  tone: 'success' | 'danger' | 'neutral';
} {
  if (r.deletedAt) return { label: 'Borrada', tone: 'danger' };
  return r.isPublished ? { label: 'Publicada', tone: 'success' } : { label: 'No publicada', tone: 'neutral' };
}

// ── Formatting ─────────────────────────────────────────────────────────────────

const kmFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const intFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });

/** "12,35 km"; an em dash without a value. */
export const formatKm = (km: number | null | undefined): string => (km == null ? '—' : `${kmFormat.format(km)} km`);
/** "1.240 m"; an em dash without a value. */
export const formatMeters = (m: number | null | undefined): string => (m == null ? '—' : `${intFormat.format(m)} m`);

// ── Query string ───────────────────────────────────────────────────────────────

/** GET /api/webadmin/routes */
export function routesQuery({ search, status, offset }: { search: string; status: AdminRouteStatus; offset: number }): string {
  const params = new URLSearchParams({ limit: String(ROUTES_PAGE_SIZE), offset: String(offset) });
  if (search.trim()) params.set('search', search.trim());
  if (status !== 'all') params.set('status', status);
  return params.toString();
}

// ── Edit form ──────────────────────────────────────────────────────────────────

/** Manual stats (only for routes without GPX: with one they come from the file). */
export const ROUTE_MANUAL_STATS = ['distanceKm', 'elevationGainM', 'elevationLossM', 'maxAltitudeM'] as const;
export type RouteManualStat = (typeof ROUTE_MANUAL_STATS)[number];

export interface RouteFormValues {
  title: string;
  description: string;
  difficulty: RouteDifficulty | '';
  terrain: RouteTerrain[];
  routeType: RouteType | '';
  url: string;
  sports: SportSlug[];
  /** Typed minutes per sport ('' = automatic). */
  estimatedMinutes: Partial<Record<SportSlug, string>>;
  distanceKm: string;
  elevationGainM: string;
  elevationLossM: string;
  maxAltitudeM: string;
}

const str = (n: number | null | undefined) => (n == null ? '' : String(n));

export function routeToForm(r: AdminRouteDetail): RouteFormValues {
  const estimatedMinutes: Partial<Record<SportSlug, string>> = {};
  for (const s of r.sports) estimatedMinutes[s.sport] = s.estimateIsManual ? str(s.estimatedMinutes) : '';
  return {
    title: r.title,
    description: r.description ?? '',
    difficulty: r.difficulty ?? '',
    terrain: [...r.terrain],
    routeType: r.routeType ?? '',
    url: r.url ?? '',
    sports: sortRouteSports(r.sports.map((s) => s.sport)),
    estimatedMinutes,
    distanceKm: str(r.distanceKm),
    elevationGainM: str(r.elevationGainM),
    elevationLossM: str(r.elevationLossM),
    maxAltitudeM: str(r.maxAltitudeM),
  };
}

/** Catalogue order. */
export const sortRouteSports = (sports: SportSlug[]): SportSlug[] =>
  [...sports].sort((a, b) => SPORT_SLUGS.indexOf(a) - SPORT_SLUGS.indexOf(b));

const sameSet = <T>(a: T[], b: T[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Numbers typed with a comma or dot; anything else stays a string so parseRoutePayload rejects it. */
function numberOrRaw(value: string): number | string | null {
  const t = value.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : t;
}

/**
 * PATCH body with only what changed between `initial` and `values` (raw: parseRoutePayload
 * validates it). Stats are never sent for a GPX route. Estimates are sent for sports the route
 * keeps; an emptied one is `null` (back to automatic).
 */
export function routeFormChanges(initial: RouteFormValues, values: RouteFormValues, hasGpx: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.title.trim() !== initial.title.trim()) body.title = values.title;
  if (values.description.trim() !== initial.description.trim()) body.description = values.description;
  if (values.difficulty !== initial.difficulty) body.difficulty = values.difficulty || null;
  if (!sameSet(values.terrain, initial.terrain)) body.terrain = values.terrain;
  if (values.routeType !== initial.routeType) body.routeType = values.routeType || null;
  if (values.url.trim() !== initial.url.trim()) body.url = values.url;
  if (!sameSet(values.sports, initial.sports)) body.sports = sortRouteSports(values.sports);

  const minutes: Record<string, unknown> = {};
  for (const sport of values.sports) {
    const now = (values.estimatedMinutes[sport] ?? '').trim();
    const before = initial.sports.includes(sport) ? (initial.estimatedMinutes[sport] ?? '').trim() : '';
    if (now !== before) minutes[sport] = numberOrRaw(now);
  }
  if (Object.keys(minutes).length > 0) body.estimatedMinutes = minutes;

  if (!hasGpx) {
    for (const key of ROUTE_MANUAL_STATS) {
      if (values[key].trim() !== initial[key].trim()) body[key] = numberOrRaw(values[key]);
    }
  }
  return body;
}

// ── Errors ─────────────────────────────────────────────────────────────────────

/** An error the form shows under a field (or above the buttons without `field`). */
export interface RouteFormError {
  field?: RouteField;
  message: string;
}

const FORM_FIELDS: readonly string[] = [
  'title',
  'description',
  'difficulty',
  'terrain',
  'routeType',
  'url',
  'sports',
  'estimatedMinutes',
  ...ROUTE_MANUAL_STATS,
];

export const isRouteFormField = (field: unknown): field is RouteField =>
  typeof field === 'string' && FORM_FIELDS.includes(field);

export function routeFieldMessage(field: string, code: RouteErrorCode | string): string {
  switch (code) {
    case 'required':
      return field === 'sports' ? 'Elige al menos un deporte.' : 'Este campo es obligatorio.';
    case 'too_short':
      return `Demasiado corto (mínimo ${ROUTE_LIMITS.titleMin} caracteres).`;
    case 'too_long':
      if (field === 'title') return `Demasiado largo (máximo ${ROUTE_LIMITS.titleMax} caracteres).`;
      if (field === 'description') return `Demasiado largo (máximo ${ROUTE_LIMITS.descriptionMax} caracteres).`;
      if (field === 'url') return `Demasiado larga (máximo ${ROUTE_LIMITS.urlMax} caracteres).`;
      return 'Demasiado largo.';
    case 'too_many':
      if (field === 'sports') return `Como mucho ${ROUTE_LIMITS.sportsMax} deportes.`;
      if (field === 'distanceKm') return `Como mucho ${ROUTE_LIMITS.maxDistanceKm} km.`;
      if (field === 'estimatedMinutes') return `Como mucho ${MEETUP_MAX_ESTIMATED_MINUTES} minutos.`;
      return 'Valor demasiado alto.';
    case 'duplicate':
      return 'Hay un deporte repetido.';
    case 'not_applicable':
      return 'Esta ruta tiene GPX: sus estadísticas salen del archivo y no se editan.';
    case 'not_found':
      return field === 'sports' ? 'Ese deporte no existe o está desactivado.' : 'No existe.';
    default:
      if (field === 'url') return 'Debe ser una URL http:// o https://.';
      if (field === 'distanceKm') return 'Debe ser un número mayor que 0.';
      if (field === 'estimatedMinutes') return 'Debe ser un número entero de minutos.';
      if (field === 'elevationGainM' || field === 'elevationLossM' || field === 'maxAltitudeM') {
        return 'Debe ser un número entero de metros.';
      }
      return 'Valor no válido.';
  }
}

/** Turns the backend's 400 details `{ field, code }` (or a parse failure) into a form error. */
export function routeErrorFromDetails(details: unknown, fallback: string): RouteFormError {
  if (details && typeof details === 'object') {
    const d = details as { field?: unknown; code?: unknown };
    if (isRouteFormField(d.field)) {
      return { field: d.field, message: routeFieldMessage(d.field, typeof d.code === 'string' ? d.code : 'invalid') };
    }
  }
  return { message: fallback };
}

/** `{ meetups, series }` of a 409 route_in_use, else null. */
export function routeInUse(details: unknown): { meetups: number; series: number } | null {
  if (!details || typeof details !== 'object') return null;
  const d = details as { reason?: unknown; meetups?: unknown; series?: unknown };
  if (d.reason !== 'route_in_use') return null;
  return { meetups: Number(d.meetups) || 0, series: Number(d.series) || 0 };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const routeInUseMessage = ({ meetups, series }: { meetups: number; series: number }): string =>
  `Usada en ${plural(meetups, 'cita', 'citas')} y ${plural(series, 'serie', 'series')}: despublícala en lugar de borrarla.`;
