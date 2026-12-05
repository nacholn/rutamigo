import {
  ADMIN_MEETUPS_PAGE_SIZE,
  SPORT_PRIMARY_METRIC,
  formatPace,
  hasPace,
  localDateTimeToInstant,
  paceToSpeedKmh,
  parsePace,
  speedKmhToPace,
  type AdminMeetupDetail,
  type AdminMeetupWhen,
  type DisciplineSlug,
  type Level,
  type MeetupStatus,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';
import type { MunicipalityOption } from '@/components/SearchSelect';

/**
 * Meetups in the admin panel: labels, list query, the edit form and its diff, and the Spanish
 * messages for the backend's `{ field, code }` / `reason` errors. See docs/features/FEATURE_MEETUPS.md.
 */

export { ADMIN_MEETUPS_PAGE_SIZE };

// ── Labels (Spanish only) ──────────────────────────────────────────────────────

export const MEETUP_STATUS_LABEL: Record<MeetupStatus, string> = {
  scheduled: 'Programada',
  in_progress: 'En marcha',
  finished: 'Terminada',
  cancelled: 'Cancelada',
};

export const MEETUP_WHEN_LABEL: Record<AdminMeetupWhen, string> = {
  upcoming: 'Próximas',
  past: 'Pasadas',
  all: 'Todas',
};

export function meetupStatusOf(status: MeetupStatus): { label: string; tone: 'primary' | 'accent' | 'neutral' | 'danger' } {
  const tone = { scheduled: 'primary', in_progress: 'accent', finished: 'neutral', cancelled: 'danger' } as const;
  return { label: MEETUP_STATUS_LABEL[status], tone: tone[status] };
}

/** "Quedan 3 · 7/10", "12 apuntados" without a cap. */
export function seatsLabel(counts: { signedUp: number; guests: number; capacity: number | null; waitlisted: number }): string {
  const taken = counts.signedUp + counts.guests;
  const base = counts.capacity === null ? `${taken} apuntados` : `${taken}/${counts.capacity}`;
  return counts.waitlisted > 0 ? `${base} · ${counts.waitlisted} en espera` : base;
}

// ── Dates in the meetup's own zone ─────────────────────────────────────────────

/** ISO instant → { date: 'YYYY-MM-DD', time: 'HH:MM' } as the clock reads in `timeZone`. */
export function instantToLocal(iso: string, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** "sáb 5 dic 2026, 09:30" in the meetup's zone. */
export function formatMeetupDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

// ── Query string ───────────────────────────────────────────────────────────────

export interface MeetupFilters {
  search: string;
  sport: SportSlug | '';
  status: MeetupStatus | '';
  when: AdminMeetupWhen;
  offset: number;
}

/** GET /api/webadmin/meetups */
export function meetupsQuery({ search, sport, status, when, offset }: MeetupFilters): string {
  const params = new URLSearchParams({ limit: String(ADMIN_MEETUPS_PAGE_SIZE), offset: String(offset), when });
  if (search.trim()) params.set('search', search.trim());
  if (sport) params.set('sport', sport);
  if (status) params.set('status', status);
  return params.toString();
}

// ── Edit form ──────────────────────────────────────────────────────────────────

export interface MeetupFormValues {
  title: string;
  description: string;
  discipline: DisciplineSlug | '';
  date: string;
  time: string;
  municipality: MunicipalityOption | null;
  meetingPointName: string;
  distanceKm: string;
  elevationGainM: string;
  estimatedMinutes: string;
  level: Level | '';
  /** Fastest end: "m:ss" for pace sports, km/h for speed sports. */
  paceFast: string;
  paceSlow: string;
  maxParticipants: string;
  visibility: Visibility;
  instagramUrl: string;
  facebookUrl: string;
  stravaUrl: string;
}

const str = (n: number | null | undefined) => (n == null ? '' : String(n));
export const usesSpeed = (sport: SportSlug) => SPORT_PRIMARY_METRIC[sport] === 'speed';

/** s/km → what the pace input shows for `sport`. */
const paceText = (sport: SportSlug, sec: number | null) =>
  sec === null ? '' : usesSpeed(sport) ? String(paceToSpeedKmh(sec)).replace('.', ',') : formatPace(sec);

export function meetupToForm(m: AdminMeetupDetail): MeetupFormValues {
  const local = instantToLocal(m.startsAt, m.timezone);
  return {
    title: m.title,
    description: m.description ?? '',
    discipline: m.discipline ?? '',
    date: local.date,
    time: local.time,
    municipality: { id: m.municipality.id, name: m.municipality.name, provinceName: m.municipality.provinceName },
    meetingPointName: m.meetingPointName ?? '',
    distanceKm: str(m.distanceKm),
    elevationGainM: str(m.elevationGainM),
    estimatedMinutes: str(m.estimatedMinutes),
    level: m.level ?? '',
    // Speed sports: the fastest pace (min s/km) is the highest speed.
    paceFast: paceText(m.sport, m.paceMinSecPerKm),
    paceSlow: paceText(m.sport, m.paceMaxSecPerKm),
    maxParticipants: str(m.maxParticipants),
    visibility: m.visibility,
    instagramUrl: m.instagramUrl ?? '',
    facebookUrl: m.facebookUrl ?? '',
    stravaUrl: m.stravaUrl ?? '',
  };
}

export interface MeetupFormError {
  field: string | null;
  message: string;
}

const blankToNull = (v: string) => (v.trim() === '' ? null : v.trim());
const numberOrNull = (v: string) => (v.trim() === '' ? null : Number(v.trim().replace(',', '.')));

/** Typed pace / speed → s/km; null when empty, undefined when it does not parse. */
function readPace(sport: SportSlug, text: string): number | null | undefined {
  if (!text.trim()) return null;
  if (usesSpeed(sport)) {
    const kmh = Number(text.trim().replace(',', '.'));
    return speedKmhToPace(kmh) ?? undefined;
  }
  return parsePace(text) ?? undefined;
}

/**
 * The PATCH body with only what changed (field names of MeetupPayload), or the first error
 * found while converting the typed values.
 */
export function meetupFormChanges(
  initial: MeetupFormValues,
  values: MeetupFormValues,
  meetup: Pick<AdminMeetupDetail, 'sport' | 'timezone'>
): { ok: true; body: Record<string, unknown> } | ({ ok: false } & MeetupFormError) {
  const body: Record<string, unknown> = {};
  const changed = (key: keyof MeetupFormValues) => JSON.stringify(initial[key]) !== JSON.stringify(values[key]);

  if (changed('title')) body.title = values.title.trim();
  if (changed('description')) body.description = blankToNull(values.description);
  if (changed('discipline')) body.discipline = values.discipline || null;
  if (changed('date') || changed('time')) {
    const instant = localDateTimeToInstant(values.date, values.time, meetup.timezone);
    if (!instant) return { ok: false, field: 'startsAt', message: 'Fecha u hora no válida.' };
    body.startsAt = instant.toISOString();
  }
  if (changed('municipality')) {
    if (!values.municipality) return { ok: false, field: 'municipalityId', message: fieldErrorMessage('municipalityId', 'required') };
    body.municipalityId = values.municipality.id;
  }
  if (changed('meetingPointName')) body.meetingPointName = blankToNull(values.meetingPointName);
  for (const key of ['distanceKm', 'elevationGainM', 'estimatedMinutes', 'maxParticipants'] as const) {
    if (!changed(key)) continue;
    const n = numberOrNull(values[key]);
    if (n !== null && !Number.isFinite(n)) return { ok: false, field: key, message: fieldErrorMessage(key, 'invalid') };
    body[key] = n;
  }
  if (changed('level')) body.level = values.level || null;
  if (hasPace(meetup.sport) && (changed('paceFast') || changed('paceSlow'))) {
    const fast = readPace(meetup.sport, values.paceFast);
    if (fast === undefined) return { ok: false, field: 'paceMinSecPerKm', message: fieldErrorMessage('paceMinSecPerKm', 'invalid') };
    const slow = readPace(meetup.sport, values.paceSlow);
    if (slow === undefined) return { ok: false, field: 'paceMaxSecPerKm', message: fieldErrorMessage('paceMaxSecPerKm', 'invalid') };
    body.paceMinSecPerKm = fast;
    body.paceMaxSecPerKm = slow;
  }
  if (changed('visibility')) body.visibility = values.visibility;
  for (const key of ['instagramUrl', 'facebookUrl', 'stravaUrl'] as const) {
    if (changed(key)) body[key] = blankToNull(values[key]);
  }
  return { ok: true, body };
}

// ── Errors ─────────────────────────────────────────────────────────────────────

const FIELD_LABEL: Record<string, string> = {
  title: 'El título',
  description: 'La descripción',
  discipline: 'La modalidad',
  startsAt: 'La fecha',
  municipalityId: 'El municipio',
  meetingPointName: 'El punto de encuentro',
  distanceKm: 'La distancia',
  elevationGainM: 'El desnivel',
  estimatedMinutes: 'La duración',
  level: 'El nivel',
  paceMinSecPerKm: 'El ritmo',
  paceMaxSecPerKm: 'El ritmo',
  maxParticipants: 'Las plazas',
  visibility: 'La visibilidad',
  instagramUrl: 'El enlace',
  facebookUrl: 'El enlace',
  stravaUrl: 'El enlace',
  reason: 'El motivo',
};

export function fieldErrorMessage(field: string, code: string, extra: Record<string, unknown> = {}): string {
  const label = FIELD_LABEL[field] ?? 'Este campo';
  switch (code) {
    case 'required':
      return `${label} es obligatorio.`;
    case 'too_short':
      return `${label} es demasiado corto.`;
    case 'too_long':
      return `${label} es demasiado largo.`;
    case 'too_many':
      return `${label} supera el máximo.`;
    case 'past':
      return 'La fecha ya ha pasado.';
    case 'too_far':
      return 'La fecha está demasiado lejos (máximo un año).';
    case 'mismatch':
      return 'Esa modalidad no es de este deporte.';
    case 'out_of_range':
      return 'Ritmo fuera del rango del deporte.';
    case 'range':
      return 'El ritmo rápido no puede ser más lento que el lento.';
    case 'not_applicable':
      return 'Este deporte no usa ritmo.';
    case 'group_private':
      return 'Las citas de un grupo privado son privadas.';
    case 'group_required':
      return 'Una cita privada necesita un grupo.';
    case 'below_occupied':
      return `Ya hay ${typeof extra.occupied === 'number' ? extra.occupied : 'más'} plazas ocupadas.`;
    case 'not_found':
      return `${label} no existe.`;
    default:
      return `${label} no es válido.`;
  }
}

const REASON_MESSAGE: Record<string, string> = {
  meetup_not_found: 'La cita ya no existe.',
  meetup_not_editable: 'Solo se pueden editar citas programadas.',
  not_cancellable: 'Una cita empezada o terminada no se puede cancelar.',
  not_cancelled: 'La cita no está cancelada.',
  meetup_in_past: 'No se puede reactivar: la fecha ya ha pasado.',
};

/** `{ field, code }` or `{ reason }` of a failed call → a Spanish message (and its field). */
export function meetupErrorFromDetails(details: unknown, fallback: string): MeetupFormError {
  const d = (details ?? {}) as Record<string, unknown>;
  if (typeof d.field === 'string' && typeof d.code === 'string') {
    return { field: d.field, message: fieldErrorMessage(d.field, d.code, d) };
  }
  if (typeof d.reason === 'string' && REASON_MESSAGE[d.reason]) return { field: null, message: REASON_MESSAGE[d.reason]! };
  return { field: null, message: fallback };
}
