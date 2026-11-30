import {
  DEFAULT_MAX_MEETUP_PARTICIPANTS,
  DEFAULT_MEETUP_TIMEZONE,
  SPORT_PRIMARY_METRIC,
  formatPace,
  getSportAttributes,
  isDisciplineOf,
  isSportSlug,
  localDateTimeToInstant,
  paceToSpeedKmh,
  parseMeetupPayload,
  type MeetupDetail,
  type MeetupField,
  type MeetupFieldError,
  type MeetupPayload,
  type Municipality,
  type RouteDetail,
  type RouteSport,
  type RouteSummary,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';
import { addDaysToKey, dayKeyOf, timeKeyOf, todayKey } from './meetups';

/**
 * The meetup form (create wizard and edit page): what the inputs hold (strings, as typed), how
 * that becomes the API body, and per-step validation with the shared `parseMeetupPayload`.
 */

/** The town (its centroid, when known, centres the map picker). */
export type DraftMunicipality = Pick<Municipality, 'id' | 'name' | 'provinceName'> &
  Partial<Pick<Municipality, 'latitude' | 'longitude'>>;

/** The group a meetup is created in, as much as the form needs. */
export interface MeetupDraftGroup {
  id: string;
  slug: string;
  name: string;
  sports: SportSlug[];
  visibility: Visibility;
  maxMeetupParticipants: number;
  /** The viewer is an active owner / admin (may create a recurring series). */
  canManage?: boolean;
}

/**
 * The route a meetup follows, as much as the form needs: its stats fill distance, elevation and
 * duration when those are left empty (the backend does the same, prefillFromRoute).
 */
export interface MeetupDraftRoute {
  id: string;
  slug: string;
  title: string;
  /** Unknown (null) when only the meetup's route reference is loaded (edit). */
  distanceKm: number | null;
  elevationGainM: number | null;
  sports: RouteSport[];
  municipality?: Pick<Municipality, 'id' | 'name' | 'provinceName'> | null;
}

export interface MeetupDraft {
  /** null = personal meetup (always public, cap ≤ DEFAULT_MAX_MEETUP_PARTICIPANTS). */
  group: MeetupDraftGroup | null;
  /** Optional route (step 3). Older stored drafts may lack it: read it with `?? null`. */
  route?: MeetupDraftRoute | null;
  sport: SportSlug | '';
  discipline: string;
  /** Wall clock in `timezone`: "2026-12-05" and "09:30". */
  date: string;
  time: string;
  timezone: string;
  municipality: DraftMunicipality | null;
  title: string;
  description: string;
  meetingPointName: string;
  meetingLatitude: number | null;
  meetingLongitude: number | null;
  distanceKm: string;
  elevationGainM: string;
  durationHours: string;
  durationMinutes: string;
  level: string;
  /** Pace sports, "m:ss" per km (min = fastest). */
  paceMin: string;
  paceMax: string;
  /** Speed sports (cycling), km/h (min = slowest). */
  speedMin: string;
  speedMax: string;
  attributes: Record<string, boolean>;
  maxParticipants: string;
  visibility: Visibility;
  instagramUrl: string;
  facebookUrl: string;
  stravaUrl: string;
}

export const MEETUP_STEPS = ['basics', 'details', 'plan', 'summary'] as const;
export type MeetupStep = (typeof MEETUP_STEPS)[number];

/** Which step asks each field (backend errors jump there). */
export const MEETUP_STEP_FIELDS: Record<Exclude<MeetupStep, 'summary'>, readonly MeetupField[]> = {
  basics: ['groupId', 'sport', 'discipline', 'startsAt', 'timezone', 'municipalityId'],
  details: ['title', 'description', 'meetingPointName', 'meetingLatitude', 'meetingLongitude', 'instagramUrl', 'facebookUrl', 'stravaUrl'],
  plan: [
    'routeId',
    'distanceKm',
    'elevationGainM',
    'estimatedMinutes',
    'level',
    'paceMinSecPerKm',
    'paceMaxSecPerKm',
    'attributes',
    'maxParticipants',
    'visibility',
  ],
};

export function stepOfField(field: string): number {
  const index = (['basics', 'details', 'plan'] as const).findIndex((step) =>
    (MEETUP_STEP_FIELDS[step] as readonly string[]).includes(field)
  );
  return index === -1 ? 0 : index;
}

/** Capacity limit of the form: the group's cap, or the personal-meetup default. */
export const draftCapacityLimit = (draft: Pick<MeetupDraft, 'group'>) =>
  draft.group?.maxMeetupParticipants ?? DEFAULT_MAX_MEETUP_PARTICIPANTS;

/** Visibility the group forces: private groups → private, personal meetups → public; null = free. */
export function forcedVisibility(group: MeetupDraftGroup | null): Visibility | null {
  if (!group) return 'public';
  return group.visibility === 'private' ? 'private' : null;
}

export function emptyMeetupDraft({
  timeZone,
  group = null,
  sport = '',
  municipality = null,
  now = new Date(),
}: {
  timeZone: string;
  group?: MeetupDraftGroup | null;
  sport?: SportSlug | '';
  municipality?: DraftMunicipality | null;
  now?: Date;
}): MeetupDraft {
  const draft: MeetupDraft = {
    group: null,
    route: null,
    sport: '',
    discipline: '',
    // Tomorrow morning in the viewer's zone (not in UTC).
    date: addDaysToKey(todayKey(timeZone, now), 1),
    time: '09:00',
    timezone: timeZone,
    municipality,
    title: '',
    description: '',
    meetingPointName: '',
    meetingLatitude: null,
    meetingLongitude: null,
    distanceKm: '',
    elevationGainM: '',
    durationHours: '',
    durationMinutes: '',
    level: '',
    paceMin: '',
    paceMax: '',
    speedMin: '',
    speedMax: '',
    attributes: {},
    maxParticipants: String(DEFAULT_MAX_MEETUP_PARTICIPANTS),
    visibility: 'public',
    instagramUrl: '',
    facebookUrl: '',
    stravaUrl: '',
  };
  return withGroup(draft, group, sport);
}

/** Switches the group: sport limited to the group's, cap and visibility from it. */
export function withGroup(draft: MeetupDraft, group: MeetupDraftGroup | null, preferredSport: SportSlug | '' = draft.sport): MeetupDraft {
  const sports = group?.sports ?? [];
  const sport: SportSlug | '' = group
    ? preferredSport && sports.includes(preferredSport as SportSlug)
      ? preferredSport
      : (sports[0] ?? '')
    : preferredSport;
  return withSport(
    {
      ...draft,
      group,
      maxParticipants: String(group?.maxMeetupParticipants ?? DEFAULT_MAX_MEETUP_PARTICIPANTS),
      visibility: forcedVisibility(group) ?? draft.visibility,
    },
    sport
  );
}

/** Switches the sport: drops a discipline and attributes that belong to another sport. */
export function withSport(draft: MeetupDraft, sport: SportSlug | ''): MeetupDraft {
  if (sport === draft.sport) return draft;
  const keys = sport ? getSportAttributes(sport, 'meetup').map((a) => a.key) : [];
  return {
    ...draft,
    sport,
    discipline: sport && isDisciplineOf(sport, draft.discipline) ? draft.discipline : '',
    attributes: Object.fromEntries(Object.entries(draft.attributes).filter(([key]) => keys.includes(key))),
  };
}

/** What a route fills in for `sport` (the estimate is that sport's, as in route_sports). */
export function routeDefaults(
  route: MeetupDraftRoute | null | undefined,
  sport: string
): { distanceKm: number | null; elevationGainM: number | null; estimatedMinutes: number | null } {
  if (!route) return { distanceKm: null, elevationGainM: null, estimatedMinutes: null };
  return {
    distanceKm: route.distanceKm,
    elevationGainM: route.elevationGainM,
    estimatedMinutes: route.sports.find((s) => s.sport === sport)?.estimatedMinutes ?? null,
  };
}

/** A route summary / detail as the draft's route. */
export function toDraftRoute(route: RouteSummary | RouteDetail): MeetupDraftRoute {
  return {
    id: route.id,
    slug: route.slug,
    title: route.title,
    distanceKm: route.distanceKm,
    elevationGainM: route.elevationGainM,
    sports: route.sports,
    municipality: route.municipality,
  };
}

/**
 * Sets the route. `adopt` (the `?route=` prefill): a personal meetup also takes the route's
 * first sport (when its own is not one of the route's) and its starting town.
 */
export function withRoute(draft: MeetupDraft, route: MeetupDraftRoute | null, { adopt = false }: { adopt?: boolean } = {}): MeetupDraft {
  let next: MeetupDraft = { ...draft, route };
  if (!route || !adopt) return next;
  const sports = route.sports.map((s) => s.sport);
  if (!draft.group && sports.length && !sports.includes(draft.sport as SportSlug)) next = withSport(next, sports[0]!);
  if (route.municipality) next = { ...next, municipality: { ...route.municipality } };
  return next;
}

/** "5:30" (also 5'30, 5.30) → 330 s/km; '' → null; anything else → 'invalid' (the parser says so). */
export function paceInput(value: string): number | null | 'invalid' {
  const text = value.trim();
  if (!text) return null;
  const match = /^(\d{1,2})[:'.’](\d{2})$/.exec(text);
  if (!match || Number(match[2]) > 59) return 'invalid';
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Hours + minutes → minutes; both empty → null; not whole numbers → 'invalid'. */
export function durationInput(hours: string, minutes: string): number | null | 'invalid' {
  const h = hours.trim();
  const m = minutes.trim();
  if (!h && !m) return null;
  if ((h && !/^\d{1,3}$/.test(h)) || (m && !/^\d{1,2}$/.test(m))) return 'invalid';
  return Number(h || 0) * 60 + Number(m || 0);
}

/** The ISO instant of the draft's wall-clock date + time in its zone ('' when not filled). */
export function draftStartsAt(draft: Pick<MeetupDraft, 'date' | 'time' | 'timezone'>): string {
  if (!draft.date && !draft.time) return '';
  const instant = localDateTimeToInstant(draft.date, draft.time, draft.timezone || DEFAULT_MEETUP_TIMEZONE);
  return instant ? instant.toISOString() : 'invalid';
}

/**
 * The body parseMeetupPayload reads (and, once valid, its `value` is what is sent). Cycling sends
 * km/h as `speedMinKmh` / `speedMaxKmh`; the parser converts them with speedKmhToPace.
 */
export function draftToBody(draft: MeetupDraft): Record<string, unknown> {
  const sport = draft.sport;
  const metric = isSportSlug(sport) ? SPORT_PRIMARY_METRIC[sport] : 'pace';
  const allowed = isSportSlug(sport) ? getSportAttributes(sport, 'meetup').map((a) => a.key) : [];
  const attributes = Object.fromEntries(
    Object.entries(draft.attributes).filter(([key, on]) => on && allowed.includes(key))
  );
  const route = draft.route ?? null;
  const fromRoute = routeDefaults(route, sport);
  const blank = (v: string) => !v.trim();
  const duration = durationInput(draft.durationHours, draft.durationMinutes);
  const body: Record<string, unknown> = {
    sport,
    discipline: draft.discipline || null,
    groupId: draft.group?.id ?? null,
    routeId: route?.id ?? null,
    title: draft.title,
    description: draft.description,
    startsAt: draftStartsAt(draft),
    timezone: draft.timezone,
    municipalityId: draft.municipality?.id ?? '',
    meetingPointName: draft.meetingPointName,
    meetingLatitude: draft.meetingLatitude,
    meetingLongitude: draft.meetingLongitude,
    // Left empty with a route: the route's values, as the backend would fill them.
    distanceKm: blank(draft.distanceKm) && fromRoute.distanceKm !== null ? fromRoute.distanceKm : draft.distanceKm,
    elevationGainM: blank(draft.elevationGainM) && fromRoute.elevationGainM !== null ? fromRoute.elevationGainM : draft.elevationGainM,
    estimatedMinutes: duration === null && fromRoute.estimatedMinutes !== null ? fromRoute.estimatedMinutes : duration,
    level: draft.level || null,
    paceMinSecPerKm: null,
    paceMaxSecPerKm: null,
    attributes,
    maxParticipants: draft.maxParticipants,
    visibility: draft.visibility,
    instagramUrl: draft.instagramUrl,
    facebookUrl: draft.facebookUrl,
    stravaUrl: draft.stravaUrl,
  };
  if (metric === 'pace') {
    body.paceMinSecPerKm = paceInput(draft.paceMin);
    body.paceMaxSecPerKm = paceInput(draft.paceMax);
  } else if (metric === 'speed') {
    // The fastest speed is the minimum pace.
    body.speedMaxKmh = draft.speedMax.trim() || null;
    body.speedMinKmh = draft.speedMin.trim() || null;
  }
  return body;
}

export interface MeetupFormError extends MeetupFieldError {
  /** Extra values for the message (`max` for too_many, `occupied` for below_occupied). */
  values?: Record<string, number>;
}

/** Rules that need the group (the backend checks them too, with the database). */
function contextErrors(draft: MeetupDraft): MeetupFormError[] {
  const errors: MeetupFormError[] = [];
  if (draft.group && isSportSlug(draft.sport) && !draft.group.sports.includes(draft.sport)) {
    errors.push({ field: 'sport', code: 'not_in_group' });
  }
  if (!draft.group && draft.visibility === 'private') errors.push({ field: 'visibility', code: 'group_required' });
  if (draft.group?.visibility === 'private' && draft.visibility === 'public') {
    errors.push({ field: 'visibility', code: 'group_private' });
  }
  const cap = Number(draft.maxParticipants);
  const limit = draftCapacityLimit(draft);
  if (Number.isInteger(cap) && cap > limit) {
    errors.push({ field: 'maxParticipants', code: 'too_many', values: { max: limit } });
  }
  return errors;
}

/** A valid stand-in per field, so a step is checked without the later ones getting in the way. */
function placeholder(field: string, now: Date): unknown {
  switch (field) {
    case 'sport':
      return 'running';
    case 'title':
      return 'Meetup';
    case 'startsAt':
      return new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    case 'timezone':
      return DEFAULT_MEETUP_TIMEZONE;
    case 'municipalityId':
      return '28079';
    case 'distanceKm':
      return 1;
    case 'elevationGainM':
      return 0;
    case 'estimatedMinutes':
      return 60;
    default:
      return null;
  }
}

/** Neutralises `field` (and what parses into it) in a body. */
function neutralise(body: Record<string, unknown>, field: string, now: Date) {
  body[field] = placeholder(field, now);
  if (field === 'sport') body.discipline = null;
  if (field === 'paceMinSecPerKm') delete body.speedMaxKmh;
  if (field === 'paceMaxSecPerKm') delete body.speedMinKmh;
  if (field === 'meetingLatitude' || field === 'meetingLongitude') {
    body.meetingLatitude = null;
    body.meetingLongitude = null;
  }
}

/**
 * Every error of the steps up to `step` (0 basics · 1 details · 2 plan), later steps ignored.
 * `parseMeetupPayload` stops at the first error, so each found field is neutralised and the
 * body parsed again until it passes.
 */
export function validateMeetupDraft(
  draft: MeetupDraft,
  step: number,
  { now = new Date(), requireFuture = true }: { now?: Date; requireFuture?: boolean } = {}
): MeetupFormError[] {
  const body = draftToBody(draft);
  const later = (['basics', 'details', 'plan'] as const).slice(step + 1).flatMap((s) => MEETUP_STEP_FIELDS[s]);
  for (const field of later) neutralise(body, field, now);

  const errors: MeetupFormError[] = [];
  for (let i = 0; i < 30; i++) {
    const result = parseMeetupPayload(body, { now, requireFuture });
    if (result.ok) break;
    if (!errors.some((e) => e.field === result.field)) errors.push({ field: result.field, code: result.code });
    neutralise(body, result.field, now);
  }
  for (const error of contextErrors(draft)) {
    if (stepOfField(error.field) <= step && !errors.some((e) => e.field === error.field)) errors.push(error);
  }
  return errors;
}

/** The validated payload of a complete draft (null when anything is wrong). */
export function draftPayload(
  draft: MeetupDraft,
  options: { now?: Date; requireFuture?: boolean } = {}
): MeetupPayload | null {
  if (validateMeetupDraft(draft, 2, options).length > 0) return null;
  const result = parseMeetupPayload(draftToBody(draft), options);
  return result.ok ? result.value : null;
}

/** A 400 `{ field, code, max?, occupied? }` from the API as a form error, or null. */
export function meetupFormErrorFromApi(details: unknown): MeetupFormError | null {
  const d = details as { field?: unknown; code?: unknown; max?: unknown; occupied?: unknown } | undefined;
  if (typeof d?.field !== 'string' || typeof d.code !== 'string') return null;
  const values: Record<string, number> = {};
  if (typeof d.max === 'number') values.max = d.max;
  if (typeof d.occupied === 'number') values.occupied = d.occupied;
  return {
    field: d.field as MeetupField,
    code: d.code as MeetupFieldError['code'],
    ...(Object.keys(values).length ? { values } : {}),
  };
}

// ── Edit ───────────────────────────────────────────────────────────────────────

/** The form of a stored meetup (its own zone, so the wall clock reads as planned). */
export function detailToDraft(meetup: MeetupDetail): MeetupDraft {
  const metric = SPORT_PRIMARY_METRIC[meetup.sport];
  const pace = (v: number | null) => (v === null || metric !== 'pace' ? '' : formatPace(v));
  const speed = (v: number | null) => (v === null || metric !== 'speed' ? '' : String(paceToSpeedKmh(v)));
  const minutes = meetup.estimatedMinutes;
  return {
    group: meetup.group
      ? {
          id: meetup.group.id,
          slug: meetup.group.slug,
          name: meetup.group.name,
          // Sport and group never change after creation.
          sports: [meetup.sport],
          visibility: meetup.group.visibility,
          maxMeetupParticipants: meetup.group.maxMeetupParticipants,
        }
      : null,
    route: meetup.route
      ? { id: meetup.route.id, slug: meetup.route.slug, title: meetup.route.title, distanceKm: null, elevationGainM: null, sports: [] }
      : null,
    sport: meetup.sport,
    discipline: meetup.discipline ?? '',
    date: dayKeyOf(meetup.startsAt, meetup.timezone),
    time: timeKeyOf(meetup.startsAt, meetup.timezone),
    timezone: meetup.timezone,
    municipality: {
      id: meetup.municipality.id,
      name: meetup.municipality.name,
      provinceName: meetup.municipality.provinceName,
      latitude: meetup.municipality.latitude,
      longitude: meetup.municipality.longitude,
    },
    title: meetup.title,
    description: meetup.description ?? '',
    meetingPointName: meetup.meetingPointName ?? '',
    meetingLatitude: meetup.meetingLatitude,
    meetingLongitude: meetup.meetingLongitude,
    distanceKm: meetup.distanceKm === null ? '' : String(meetup.distanceKm),
    elevationGainM: meetup.elevationGainM === null ? '' : String(meetup.elevationGainM),
    durationHours: minutes === null ? '' : String(Math.floor(minutes / 60)),
    durationMinutes: minutes === null ? '' : String(minutes % 60),
    level: meetup.level ?? '',
    paceMin: pace(meetup.paceMinSecPerKm),
    paceMax: pace(meetup.paceMaxSecPerKm),
    // Slowest speed = maximum pace.
    speedMin: speed(meetup.paceMaxSecPerKm),
    speedMax: speed(meetup.paceMinSecPerKm),
    attributes: Object.fromEntries(Object.entries(meetup.attributes).filter(([, v]) => v === true)) as Record<string, boolean>,
    maxParticipants: meetup.counts.capacity === null ? '' : String(meetup.counts.capacity),
    visibility: meetup.visibility,
    instagramUrl: meetup.instagramUrl ?? '',
    facebookUrl: meetup.facebookUrl ?? '',
    stravaUrl: meetup.stravaUrl ?? '',
  };
}

/** Draft inputs → the payload keys they feed. */
const DRAFT_KEY_FIELDS: Partial<Record<keyof MeetupDraft, readonly (keyof MeetupPayload)[]>> = {
  route: ['routeId'],
  discipline: ['discipline'],
  date: ['startsAt', 'timezone'],
  time: ['startsAt', 'timezone'],
  timezone: ['startsAt', 'timezone'],
  municipality: ['municipalityId'],
  title: ['title'],
  description: ['description'],
  meetingPointName: ['meetingPointName'],
  meetingLatitude: ['meetingLatitude', 'meetingLongitude'],
  meetingLongitude: ['meetingLatitude', 'meetingLongitude'],
  distanceKm: ['distanceKm'],
  elevationGainM: ['elevationGainM'],
  durationHours: ['estimatedMinutes'],
  durationMinutes: ['estimatedMinutes'],
  level: ['level'],
  paceMin: ['paceMinSecPerKm', 'paceMaxSecPerKm'],
  paceMax: ['paceMinSecPerKm', 'paceMaxSecPerKm'],
  speedMin: ['paceMinSecPerKm', 'paceMaxSecPerKm'],
  speedMax: ['paceMinSecPerKm', 'paceMaxSecPerKm'],
  attributes: ['attributes'],
  maxParticipants: ['maxParticipants'],
  visibility: ['visibility'],
  instagramUrl: ['instagramUrl'],
  facebookUrl: ['facebookUrl'],
  stravaUrl: ['stravaUrl'],
};

/** True when the start (date, time or zone) was edited: only then must it be in the future. */
export const startsAtChanged = (original: MeetupDraft, draft: MeetupDraft) =>
  original.date !== draft.date || original.time !== draft.time || original.timezone !== draft.timezone;

/**
 * PATCH body: only the payload keys whose inputs changed (sport and group are never sent:
 * they are immutable). Compared on the inputs, so an untouched km/h ↔ s/km round trip never
 * changes the stored pace.
 */
export function changedPayload(original: MeetupDraft, draft: MeetupDraft, payload: MeetupPayload): Partial<MeetupPayload> {
  const keys = new Set<keyof MeetupPayload>();
  for (const [key, fields] of Object.entries(DRAFT_KEY_FIELDS) as [keyof MeetupDraft, readonly (keyof MeetupPayload)[]][]) {
    const before = key === 'route' ? (original.route?.id ?? null) : original[key];
    const after = key === 'route' ? (draft.route?.id ?? null) : draft[key];
    if (JSON.stringify(before) !== JSON.stringify(after)) fields.forEach((f) => keys.add(f));
  }
  const patch: Partial<MeetupPayload> = {};
  for (const key of keys) (patch as Record<string, unknown>)[key] = payload[key];
  return patch;
}
