import {
  GROUP_DEFAULT_MAX_MEETUP_PARTICIPANTS,
  GROUP_NAME_MAX_LENGTH,
  GROUP_NAME_MIN_LENGTH,
  SPORT_SLUGS,
  type AdminGroup,
  type AdminGroupStatus,
  type AdminGroupSuggestion,
  type GroupErrorCode,
  type GroupField,
  type GroupMemberStatus,
  type GroupMunicipality,
  type GroupRole,
  type GroupSport,
  type GroupSuggestionStatus,
  type GroupType,
  type JoinPolicy,
  type Level,
  type ShowJoinConfirmation,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';

export const GROUPS_PAGE_SIZE = 25;

// ── Labels (the admin panel is Spanish only) ────────────────────────────────────

export const SPORT_LABEL: Record<SportSlug, string> = {
  running: 'Running',
  trail: 'Trail',
  trekking: 'Trekking',
  cycling: 'Ciclismo',
};
export const GROUP_TYPE_LABEL: Record<GroupType, string> = { club: 'Club', local: 'Local', general: 'General' };
export const VISIBILITY_LABEL: Record<Visibility, string> = { public: 'Público', private: 'Privado' };
export const JOIN_POLICY_LABEL: Record<JoinPolicy, string> = { open: 'Abierta', approval: 'Con aprobación' };
export const SHOW_JOIN_CONFIRMATION_LABEL: Record<ShowJoinConfirmation, string> = {
  always: 'Siempre',
  ask: 'Preguntar',
  none: 'Nunca',
};
export const LEVEL_LABEL: Record<Level, string> = {
  beginner: 'Iniciación',
  intermediate: 'Intermedio',
  advanced: 'Avanzado',
};
export const ROLE_LABEL: Record<GroupRole, string> = { owner: 'Propietario', admin: 'Admin', member: 'Miembro' };
export const MEMBER_STATUS_LABEL: Record<GroupMemberStatus, string> = { active: 'Activo', pending: 'Pendiente' };
export const SUGGESTION_STATUS_LABEL: Record<GroupSuggestionStatus | 'all', string> = {
  pending: 'Pendientes',
  approved: 'Aprobadas',
  rejected: 'Rechazadas',
  all: 'Todas',
};
export const GROUP_STATUS_LABEL: Record<AdminGroupStatus, string> = {
  all: 'Todos',
  active: 'Activos',
  inactive: 'Inactivos',
};

export const OWNER_REQUIRED_MESSAGE =
  'Un grupo siempre necesita propietario: para quitárselo a esta persona, nombra antes a otra propietaria (la actual pasará a admin).';
export const OWNER_UNAVAILABLE_MESSAGE = 'Esa persona no puede ser propietaria (no existe o su cuenta está bloqueada).';

// ── Query strings ──────────────────────────────────────────────────────────────

/** GET /api/webadmin/groups */
export function groupsQuery({ search, status, offset }: { search: string; status: AdminGroupStatus; offset: number }): string {
  const params = new URLSearchParams({ limit: String(GROUPS_PAGE_SIZE), offset: String(offset) });
  if (search.trim()) params.set('search', search.trim());
  if (status !== 'all') params.set('status', status);
  return params.toString();
}

/** GET /api/webadmin/group-suggestions */
export function suggestionsQuery({ status, offset }: { status: GroupSuggestionStatus | 'all'; offset: number }): string {
  return new URLSearchParams({ status, limit: String(GROUPS_PAGE_SIZE), offset: String(offset) }).toString();
}

/** GET /api/webadmin/groups/:id/members */
export function membersQuery({
  search,
  status,
  offset,
}: {
  search: string;
  status: GroupMemberStatus | 'all';
  offset: number;
}): string {
  const params = new URLSearchParams({ limit: String(GROUPS_PAGE_SIZE), offset: String(offset) });
  if (status !== 'all') params.set('status', status);
  if (search.trim()) params.set('search', search.trim());
  return params.toString();
}

// ── Group form ─────────────────────────────────────────────────────────────────

/** What the shared GroupForm edits (strings for the inputs, objects for pickers). */
export interface GroupFormValues {
  name: string;
  description: string;
  type: GroupType;
  municipality: GroupMunicipality | null;
  visibility: Visibility;
  joinPolicy: JoinPolicy;
  showJoinConfirmation: ShowJoinConfirmation;
  maxMeetupParticipants: string;
  attendanceEnabled: boolean;
  sports: GroupSport[];
  websiteUrl: string;
  instagramUrl: string;
  metaDescription: string;
}

export function emptyGroupForm(): GroupFormValues {
  return {
    name: '',
    description: '',
    type: 'general',
    municipality: null,
    visibility: 'public',
    joinPolicy: 'open',
    showJoinConfirmation: 'ask',
    maxMeetupParticipants: String(GROUP_DEFAULT_MAX_MEETUP_PARTICIPANTS),
    attendanceEnabled: true,
    sports: [],
    websiteUrl: '',
    instagramUrl: '',
    metaDescription: '',
  };
}

/** Approval form pre-filled from a suggestion (the first sport is the primary one). */
export function suggestionToForm(s: AdminGroupSuggestion): GroupFormValues {
  return {
    ...emptyGroupForm(),
    name: s.name,
    description: s.description ?? '',
    type: s.type,
    municipality: s.municipality,
    sports: sortSports(s.sports.map((sport, i) => ({ sport, levels: [], disciplines: [], isPrimary: i === 0 }))),
  };
}

export function groupToForm(g: AdminGroup): GroupFormValues {
  return {
    name: g.name,
    description: g.description ?? '',
    type: g.type,
    municipality: g.municipality,
    visibility: g.visibility,
    joinPolicy: g.joinPolicy,
    showJoinConfirmation: g.showJoinConfirmation,
    maxMeetupParticipants: String(g.maxMeetupParticipants),
    attendanceEnabled: g.attendanceEnabled,
    sports: sortSports(g.sports),
    websiteUrl: g.websiteUrl ?? '',
    instagramUrl: g.instagramUrl ?? '',
    metaDescription: g.metaDescription ?? '',
  };
}

/** Catalogue order, so the sports editor never jumps around. */
export function sortSports(sports: GroupSport[]): GroupSport[] {
  return [...sports].sort((a, b) => SPORT_SLUGS.indexOf(a.sport) - SPORT_SLUGS.indexOf(b.sport));
}

/** Adds or removes a sport keeping exactly one primary (the first one left, if needed). */
export function toggleSport(sports: GroupSport[], sport: SportSlug): GroupSport[] {
  const exists = sports.some((s) => s.sport === sport);
  const next = exists
    ? sports.filter((s) => s.sport !== sport)
    : sortSports([...sports, { sport, levels: [], disciplines: [], isPrimary: sports.length === 0 }]);
  if (next.length > 0 && !next.some((s) => s.isPrimary)) next[0] = { ...next[0], isPrimary: true };
  return next;
}

/** Raw body for parseGroupPayload (it validates, trims and normalises). */
export function formToBody(v: GroupFormValues): Record<string, unknown> {
  const max = v.maxMeetupParticipants.trim();
  return {
    name: v.name,
    description: v.description,
    type: v.type,
    municipalityId: v.municipality?.id ?? null,
    sports: v.sports,
    visibility: v.visibility,
    joinPolicy: v.joinPolicy,
    showJoinConfirmation: v.showJoinConfirmation,
    // A non-numeric value stays a string so the parser rejects it.
    maxMeetupParticipants: /^\d+$/.test(max) ? Number(max) : max,
    attendanceEnabled: v.attendanceEnabled,
    websiteUrl: v.websiteUrl,
    instagramUrl: v.instagramUrl,
    metaDescription: v.metaDescription,
  };
}

// ── Errors ─────────────────────────────────────────────────────────────────────

/** An error the form shows under a field (or at the bottom when `field` is not a group field). */
export interface GroupFormError {
  field?: GroupField | 'ownerUserId';
  message: string;
}

const FORM_FIELDS: readonly string[] = [
  'name',
  'description',
  'type',
  'municipalityId',
  'sports',
  'visibility',
  'joinPolicy',
  'maxMeetupParticipants',
  'attendanceEnabled',
  'websiteUrl',
  'instagramUrl',
  'metaDescription',
  'showJoinConfirmation',
];

/** Whether GroupForm has an input for that field. */
export const isFormField = (field: unknown): field is GroupField =>
  typeof field === 'string' && FORM_FIELDS.includes(field);

export function fieldErrorMessage(field: string, code: GroupErrorCode | string): string {
  switch (code) {
    case 'required':
      if (field === 'municipalityId') return 'Un grupo local necesita municipio.';
      if (field === 'sports') return 'Elige al menos un deporte.';
      return 'Este campo es obligatorio.';
    case 'too_short':
      return `Demasiado corto (mínimo ${GROUP_NAME_MIN_LENGTH} caracteres).`;
    case 'too_long':
      return field === 'name' ? `Demasiado largo (máximo ${GROUP_NAME_MAX_LENGTH} caracteres).` : 'Demasiado largo.';
    case 'too_many':
      return 'Demasiados elementos.';
    case 'duplicate':
      return 'Hay un deporte repetido.';
    case 'primary':
      return 'Solo un deporte puede ser el principal.';
    default:
      if (field === 'maxMeetupParticipants') return 'Debe ser un número entero entre 1 y 1000.';
      if (field === 'websiteUrl' || field === 'instagramUrl') return 'Debe ser una URL http:// o https://.';
      if (field === 'municipalityId') return 'Ese municipio no existe.';
      return 'Valor no válido.';
  }
}

/** Turns the backend's 400 details (`{ field, code }`, `owner_unavailable`) into a form error. */
export function errorFromDetails(details: unknown, fallback: string): GroupFormError {
  if (details && typeof details === 'object') {
    const d = details as { field?: unknown; code?: unknown; reason?: unknown };
    if (d.reason === 'owner_unavailable') return { field: 'ownerUserId', message: OWNER_UNAVAILABLE_MESSAGE };
    if (d.field === 'ownerUserId') return { field: 'ownerUserId', message: 'Elige un propietario válido.' };
    if (d.reason === 'not_pending') return { message: 'Esta sugerencia ya se revisó.' };
    if (isFormField(d.field)) {
      return { field: d.field, message: fieldErrorMessage(d.field, typeof d.code === 'string' ? d.code : 'invalid') };
    }
  }
  return { message: fallback };
}

/** The reason code of an error response (`details.reason`), if any. */
export function errorReason(details: unknown): string | null {
  if (details && typeof details === 'object' && typeof (details as { reason?: unknown }).reason === 'string') {
    return (details as { reason: string }).reason;
  }
  return null;
}
