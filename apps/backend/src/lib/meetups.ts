import {
  IMAGE_LIMITS,
  MEETUP_DETAIL_PARTICIPANTS,
  getMeetupSeatsLeft,
  isAttendanceWindowOpen,
  isGroupManager,
  type AttendanceStatus,
  type CursorPage,
  type DisciplineSlug,
  type GroupMemberStatus,
  type GroupRole,
  type Level,
  type MeetupCounts,
  type MeetupDetail,
  type MeetupGuest,
  type MeetupParticipant,
  type MeetupPermissions,
  type MeetupStatus,
  type MeetupSummary,
  type ParticipantStatus,
  type PublicMeetupDetail,
  type PublicMeetupSummary,
  type ShowJoinConfirmation,
  type SportAttributes,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';
import { query, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import {
  getUserSummary,
  iso,
  toUserSummary,
  USER_SUMMARY_COLUMNS,
  USER_SUMMARY_JOIN,
  type UserSummaryRow,
} from './users';

/**
 * Meetups as people see them: access rules, lists, detail and participants. Writes live in
 * meetup-participation.ts (RSVP, guests, waitlist) and meetup-lifecycle.ts (create, edit,
 * cancel, start, finish, attendance).
 *
 * Visibility for a signed-in viewer: the organiser, anyone signed up or waitlisted, active
 * members of the (active) group, and — for `public` meetups — everybody, as long as the meetup
 * has no group or its group is active and public. A `private` meetup always belongs to a group
 * and is only for its members. A meetup whose organiser is blocked either way with the viewer is
 * hidden from them (unless they are already in it). Everything else answers 404, never 403.
 *
 * SQL statements carry a leading `/* meetup:<name> *\/` tag so tests can recognise them.
 */

// ── Columns ──────────────────────────────────────────────────────────────────────

/** Needs `meetups m` + MEETUP_JOIN. */
export const MEETUP_SUMMARY_COLUMNS = `m.id, m.slug, m.sport, m.discipline, m.title, m.starts_at, m.timezone,
       m.municipality_id, mmun.name AS municipality_name, mmun.province_name,
       m.group_id, g.slug AS group_slug, g.name AS group_name, g.is_active AS group_active,
       m.level, m.pace_min_sec_per_km, m.pace_max_sec_per_km, m.distance_km, m.elevation_gain_m,
       m.estimated_minutes, m.visibility, m.status, m.max_participants, m.main_image_path_base,
       m.created_by, op.name AS organizer_name, m.series_id, m.series_detached,
       (SELECT COUNT(*) FROM meetup_participants c WHERE c.meetup_id = m.id AND c.status = 'signed_up') AS signed_up_count,
       (SELECT COUNT(*) FROM meetup_participants c WHERE c.meetup_id = m.id AND c.status = 'waitlisted') AS waitlisted_count,
       (SELECT COUNT(*) FROM meetup_guests c WHERE c.meetup_id = m.id) AS guests_count`;

export const MEETUP_JOIN = `JOIN municipalities mmun ON mmun.id = m.municipality_id
     LEFT JOIN groups g ON g.id = m.group_id
     LEFT JOIN profiles op ON op.user_id = m.created_by`;

/** The viewer's sign-up and group membership (`mine`, `gm`). */
export const viewerJoins = (viewerParam: string) => `LEFT JOIN meetup_participants mine
       ON mine.meetup_id = m.id AND mine.user_id = ${viewerParam}::uuid
     LEFT JOIN group_members gm ON gm.group_id = m.group_id AND gm.user_id = ${viewerParam}::uuid`;

/** Public tier: public meetups without group or in an active public group. */
export const PUBLIC_MEETUP_SQL = `m.visibility = 'public'
       AND (m.group_id IS NULL OR (g.is_active AND g.visibility = 'public'))`;

/** Private tier (needs viewerJoins). */
export const visibleMeetupSql = (viewerParam: string) => `((m.created_by = ${viewerParam}::uuid
         OR mine.user_id IS NOT NULL
         OR (g.is_active AND gm.status = 'active')
         OR (${PUBLIC_MEETUP_SQL}))
       AND (m.created_by IS NULL OR m.created_by = ${viewerParam}::uuid OR mine.user_id IS NOT NULL
            OR ${blockedEitherWaySql(viewerParam, 'm.created_by')}))`;

// ── Rows and serializers ─────────────────────────────────────────────────────────

export interface MeetupSummaryRow {
  id: string;
  slug: string;
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  title: string;
  starts_at: Date;
  timezone: string;
  municipality_id: string;
  municipality_name: string;
  province_name: string;
  group_id: string | null;
  group_slug: string | null;
  group_name: string | null;
  group_active: boolean | null;
  level: Level | null;
  pace_min_sec_per_km: number | null;
  pace_max_sec_per_km: number | null;
  distance_km: string | number | null;
  elevation_gain_m: number | null;
  estimated_minutes: number | null;
  visibility: Visibility;
  status: MeetupStatus;
  max_participants: number | null;
  main_image_path_base: string | null;
  created_by: string | null;
  organizer_name: string | null;
  signed_up_count: string | number;
  waitlisted_count: string | number;
  guests_count: string | number;
  my_status?: ParticipantStatus | null;
  cursor_k?: string;
  series_id?: string | null;
  series_detached?: boolean | null;
}

const num = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

export function toCounts(signedUp: number, guests: number, waitlisted: number, capacity: number | null): MeetupCounts {
  return {
    signedUp,
    guests,
    waitlisted,
    capacity,
    seatsLeft: getMeetupSeatsLeft(signedUp + guests, capacity),
  };
}

export const rowCounts = (row: MeetupSummaryRow): MeetupCounts =>
  toCounts(Number(row.signed_up_count), Number(row.guests_count), Number(row.waitlisted_count), row.max_participants);

export function toMeetupSummary(
  row: MeetupSummaryRow,
  viewer: string | null,
  distanceFromKm: number | null = null
): MeetupSummary {
  return {
    id: row.id,
    slug: row.slug,
    sport: row.sport,
    discipline: row.discipline,
    title: row.title,
    startsAt: iso(row.starts_at) as string,
    timezone: row.timezone,
    municipality: { id: row.municipality_id, name: row.municipality_name, provinceName: row.province_name },
    group:
      row.group_id && row.group_active
        ? { id: row.group_id, slug: row.group_slug ?? '', name: row.group_name ?? '' }
        : null,
    level: row.level,
    paceMinSecPerKm: row.pace_min_sec_per_km,
    paceMaxSecPerKm: row.pace_max_sec_per_km,
    distanceKm: num(row.distance_km),
    elevationGainM: row.elevation_gain_m,
    estimatedMinutes: row.estimated_minutes,
    visibility: row.visibility,
    status: row.status,
    counts: rowCounts(row),
    mainImagePathBase: row.main_image_path_base,
    distanceFromKm,
    myStatus: row.my_status ?? null,
    isOrganizer: viewer !== null && row.created_by === viewer,
    series: row.series_id ? { id: row.series_id, detached: row.series_detached === true } : null,
  };
}

export function toPublicMeetupSummary(row: MeetupSummaryRow, distanceFromKm: number | null = null): PublicMeetupSummary {
  const { myStatus: _myStatus, isOrganizer: _isOrganizer, ...rest } = toMeetupSummary(row, null, distanceFromKm);
  return { ...rest, organizerName: row.organizer_name };
}

// ── Access ───────────────────────────────────────────────────────────────────────

interface AccessRow {
  id: string;
  slug: string;
  title: string;
  sport: SportSlug;
  status: MeetupStatus;
  visibility: Visibility;
  created_by: string | null;
  group_id: string | null;
  starts_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  max_participants: number | null;
  group_slug: string | null;
  group_name: string | null;
  group_active: boolean | null;
  group_visibility: Visibility | null;
  attendance_enabled: boolean | null;
  max_meetup_participants: number | null;
  member_role: GroupRole | null;
  member_status: GroupMemberStatus | null;
  my_status: ParticipantStatus | null;
  blocked_with_organizer: boolean;
}

export interface MeetupAccess {
  id: string;
  slug: string;
  title: string;
  sport: SportSlug;
  status: MeetupStatus;
  visibility: Visibility;
  createdBy: string | null;
  startsAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  maxParticipants: number | null;
  /** null when the meetup has no group or the group was deactivated. */
  group: {
    id: string;
    slug: string;
    name: string;
    visibility: Visibility;
    attendanceEnabled: boolean;
    maxMeetupParticipants: number;
  } | null;
  memberRole: GroupRole | null;
  memberStatus: GroupMemberStatus | null;
  myStatus: ParticipantStatus | null;
  isOrganizer: boolean;
  isActiveMember: boolean;
  /** The organiser and the viewer blocked each other (either way). */
  blockedWithOrganizer: boolean;
  /** Organiser, or owner / admin of the meetup's active group. */
  canManage: boolean;
  visible: boolean;
}

export function toMeetupAccess(row: AccessRow, viewer: string): MeetupAccess {
  const groupActive = row.group_id !== null && row.group_active === true;
  const isOrganizer = row.created_by !== null && row.created_by === viewer;
  const isActiveMember = groupActive && row.member_status === 'active';
  const isManager = isActiveMember && isGroupManager(row.member_role);
  const publicVisible =
    row.visibility === 'public' && (row.group_id === null || (groupActive && row.group_visibility === 'public'));
  const inIt = isOrganizer || row.my_status !== null;
  const visible = (inIt || isActiveMember || publicVisible) && (inIt || !row.blocked_with_organizer);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    sport: row.sport,
    status: row.status,
    visibility: row.visibility,
    createdBy: row.created_by,
    startsAt: new Date(row.starts_at),
    startedAt: row.started_at ? new Date(row.started_at) : null,
    finishedAt: row.finished_at ? new Date(row.finished_at) : null,
    maxParticipants: row.max_participants,
    group: groupActive
      ? {
          id: row.group_id as string,
          slug: row.group_slug ?? '',
          name: row.group_name ?? '',
          visibility: row.group_visibility ?? 'public',
          attendanceEnabled: row.attendance_enabled === true,
          maxMeetupParticipants: Number(row.max_meetup_participants),
        }
      : null,
    memberRole: row.member_role,
    memberStatus: row.member_status,
    myStatus: row.my_status,
    isOrganizer,
    isActiveMember,
    blockedWithOrganizer: row.blocked_with_organizer === true,
    canManage: isOrganizer || isManager,
    visible,
  };
}

/**
 * The meetup as `viewer` relates to it; null when it does not exist. With `forUpdate` the meetup
 * row stays locked until the transaction ends: every seat change (RSVP, guests, capacity,
 * waitlist promotion) takes this lock first, so they are serialised.
 */
export async function getMeetupAccess(
  viewer: string,
  meetupId: string,
  db: Queryable = { query },
  { forUpdate = false } = {}
): Promise<MeetupAccess | null> {
  const result = await db.query<AccessRow>(
    `/* meetup:access */ SELECT m.id, m.slug, m.title, m.sport, m.status, m.visibility, m.created_by,
            m.group_id, m.starts_at, m.started_at, m.finished_at, m.max_participants,
            g.slug AS group_slug, g.name AS group_name, g.is_active AS group_active,
            g.visibility AS group_visibility, g.attendance_enabled, g.max_meetup_participants,
            gm.role AS member_role, gm.status AS member_status, mine.status AS my_status,
            (m.created_by IS NOT NULL AND m.created_by <> $2::uuid
             AND NOT ${blockedEitherWaySql('$2', 'm.created_by')}) AS blocked_with_organizer
     FROM meetups m
     LEFT JOIN groups g ON g.id = m.group_id
     ${viewerJoins('$2')}
     WHERE m.id = $1${forUpdate ? '\n     FOR UPDATE OF m' : ''}`,
    [meetupId, viewer]
  );
  return result.rows[0] ? toMeetupAccess(result.rows[0], viewer) : null;
}

/** Attendance can be recorded: no group, or a group with attendance on. */
export const attendanceEnabled = (a: MeetupAccess): boolean => a.group === null || a.group.attendanceEnabled;

/** A new seat or queue place can be taken. */
export const isOpenForSignUp = (a: MeetupAccess, now: Date): boolean =>
  a.status === 'scheduled' && a.startsAt.getTime() > now.getTime();

/** Whether the viewer may take a seat (visibility `private` = active members only). */
export const mayJoin = (a: MeetupAccess): boolean =>
  a.visible && (a.visibility === 'public' || a.isActiveMember || a.isOrganizer);

export function getPermissions(a: MeetupAccess, now: Date): MeetupPermissions {
  const future = a.startsAt.getTime() > now.getTime();
  return {
    canEdit: a.canManage && a.status === 'scheduled',
    canCancel: a.canManage && a.status === 'scheduled',
    canReactivate: a.canManage && a.status === 'cancelled' && future,
    canManageAttendance:
      a.canManage &&
      attendanceEnabled(a) &&
      a.status !== 'cancelled' &&
      isAttendanceWindowOpen(a.startsAt, a.startedAt, now),
    canJoin: a.myStatus === null && !a.isOrganizer && mayJoin(a) && isOpenForSignUp(a, now),
    canComment: canComment(a),
    canUploadImages: canUploadMeetupImages(a),
  };
}

/**
 * Photos (ignoring the limits): the organiser, signed-up participants (not the waitlist) and
 * owner / admins of the meetup's group; never on a cancelled meetup.
 */
export const canUploadMeetupImages = (a: MeetupAccess): boolean =>
  a.visible && a.status !== 'cancelled' && (a.canManage || a.myStatus === 'signed_up');

/** Comments are for the people in the meetup: organiser, participants and group members. */
export const canComment = (a: MeetupAccess): boolean =>
  a.visible && (a.isOrganizer || a.myStatus !== null || a.isActiveMember);

/** id of the meetup with this slug, or null. */
export async function meetupIdBySlug(slug: string): Promise<string | null> {
  const result = await query<{ id: string }>('/* meetup:by-slug */ SELECT id FROM meetups WHERE slug = $1', [slug]);
  return result.rows[0]?.id ?? null;
}

// ── Seats ────────────────────────────────────────────────────────────────────────

export interface SeatCounts {
  signedUp: number;
  waitlisted: number;
  guests: number;
}

export async function countSeats(db: Queryable, meetupId: string): Promise<SeatCounts> {
  const result = await db.query<{ signed_up: string; waitlisted: string; guests: string }>(
    `/* meetup:counts */ SELECT
       (SELECT COUNT(*) FROM meetup_participants WHERE meetup_id = $1 AND status = 'signed_up') AS signed_up,
       (SELECT COUNT(*) FROM meetup_participants WHERE meetup_id = $1 AND status = 'waitlisted') AS waitlisted,
       (SELECT COUNT(*) FROM meetup_guests WHERE meetup_id = $1) AS guests`,
    [meetupId]
  );
  const row = result.rows[0];
  return {
    signedUp: Number(row?.signed_up ?? 0),
    waitlisted: Number(row?.waitlisted ?? 0),
    guests: Number(row?.guests ?? 0),
  };
}

export const seatCountsToApi = (c: SeatCounts, capacity: number | null): MeetupCounts =>
  toCounts(c.signedUp, c.guests, c.waitlisted, capacity);

/** 1-based queue position of `userId`, or null when not waitlisted. */
export async function getWaitlistPosition(db: Queryable, meetupId: string, userId: string): Promise<number | null> {
  const result = await db.query<{ position: string }>(
    `/* meetup:waitlist-position */ SELECT position FROM (
       SELECT user_id, row_number() OVER (ORDER BY waitlisted_at, user_id) AS position
       FROM meetup_participants WHERE meetup_id = $1 AND status = 'waitlisted') q
     WHERE user_id = $2`,
    [meetupId, userId]
  );
  return result.rows[0] ? Number(result.rows[0].position) : null;
}

// ── Lists ────────────────────────────────────────────────────────────────────────

export interface MeetupFilters {
  sport: SportSlug | null;
  discipline: string | null;
  level: Level | null;
  groupId: string | null;
  municipalityId: string | null;
  provinceCode: string | null;
  /** Towns within the `near` radius with their distance (km); null = no geo filter. */
  near: Map<string, number> | null;
  from: Date | null;
  to: Date | null;
  /** Started before now, most recent first. */
  past: boolean;
  /** Private only: I am signed up or waitlisted. */
  going: boolean;
  /** Private only: I organise it. */
  organized: boolean;
  /** Private only, with organized: cancelled ones too. */
  includeCancelled: boolean;
  /** Private only: upcoming, scheduled meetups of groups I am an active member of. */
  myGroups?: boolean;
  /** Private only: leave out the meetups I am signed up or waitlisted for. */
  excludeGoing?: boolean;
}

/**
 * Meetup search sorted by start (keyset on starts_at, id): ascending, or descending with `past`.
 * Without dates or `past` it lists what is still on (scheduled or in progress). Cancelled
 * meetups never appear unless `includeCancelled` (organiser views). `myGroups`: only upcoming,
 * scheduled meetups of groups the viewer is an active member of (via the `gm` join, still under
 * the usual visibility); `excludeGoing`: not the ones the viewer is in. `viewer` null = public tier.
 */
export async function searchMeetups(
  viewer: string | null,
  filters: MeetupFilters,
  { limit, cursor }: CursorParams,
  now: Date = new Date()
): Promise<CursorPage<MeetupSummary | PublicMeetupSummary>> {
  const isPublic = viewer === null;
  const desc = filters.past;
  const params: unknown[] = [
    viewer,
    filters.sport,
    filters.discipline,
    filters.level,
    filters.groupId,
    filters.municipalityId,
    filters.provinceCode,
    filters.near ? [...filters.near.keys()] : null,
    filters.from?.toISOString() ?? null,
    filters.to?.toISOString() ?? null,
    cursor?.k ?? null,
    cursor?.id ?? null,
    limit + 1,
    now.toISOString(),
    filters.past,
    filters.includeCancelled,
    filters.going,
    filters.organized,
    filters.myGroups === true,
    filters.excludeGoing === true,
  ];
  const result = await query<MeetupSummaryRow>(
    `/* meetup:search */ SELECT ${MEETUP_SUMMARY_COLUMNS}, ${cursorTimestampSql('m.starts_at')} AS cursor_k,
            ${isPublic ? 'NULL' : 'mine.status'} AS my_status
     FROM meetups m
     ${MEETUP_JOIN}
     ${isPublic ? '' : viewerJoins('$1')}
     WHERE ${isPublic ? `$1::uuid IS NULL AND ${PUBLIC_MEETUP_SQL}` : visibleMeetupSql('$1')}
       AND ($2::text IS NULL OR m.sport = $2)
       AND ($3::text IS NULL OR m.discipline = $3)
       AND ($4::text IS NULL OR m.level = $4)
       AND ($5::uuid IS NULL OR m.group_id = $5)
       AND ($6::char(5) IS NULL OR m.municipality_id = $6)
       AND ($7::char(2) IS NULL OR mmun.province_code = $7)
       AND ($8::char(5)[] IS NULL OR m.municipality_id = ANY($8::char(5)[]))
       AND ($16::boolean OR m.status <> 'cancelled')
       AND (CASE
              WHEN $15::boolean THEN m.starts_at < $14::timestamptz
              WHEN $9::timestamptz IS NULL AND $10::timestamptz IS NULL
                THEN (m.status IN ('scheduled', 'in_progress')
                      OR (m.status = 'cancelled' AND m.starts_at >= $14::timestamptz))
              ELSE ($9::timestamptz IS NULL OR m.starts_at >= $9::timestamptz)
                   AND ($10::timestamptz IS NULL OR m.starts_at < $10::timestamptz)
            END)
       AND (NOT $17::boolean OR ${isPublic ? 'FALSE' : 'mine.user_id IS NOT NULL'})
       AND (NOT $18::boolean OR ${isPublic ? 'FALSE' : 'm.created_by = $1::uuid'})
       AND (NOT $19::boolean OR ${
         isPublic
           ? 'FALSE'
           : `(m.group_id IS NOT NULL AND g.is_active AND gm.status = 'active'
                AND m.status = 'scheduled' AND m.starts_at >= $14::timestamptz)`
       })
       AND (NOT $20::boolean OR ${isPublic ? 'FALSE' : 'mine.user_id IS NULL'})
       AND ($11::timestamptz IS NULL
            OR (m.starts_at, m.id) ${desc ? '<' : '>'} ($11::timestamptz, $12::uuid))
     ORDER BY m.starts_at ${desc ? 'DESC' : 'ASC'}, m.id ${desc ? 'DESC' : 'ASC'}
     LIMIT $13`,
    params
  );
  const distance = (row: MeetupSummaryRow) => filters.near?.get(row.municipality_id) ?? null;
  return toCursorPage(
    result.rows,
    limit,
    (row) => (isPublic ? toPublicMeetupSummary(row, distance(row)) : toMeetupSummary(row, viewer, distance(row))),
    (row) => ({ k: row.cursor_k as string, id: row.id })
  );
}

// ── Participants and guests ──────────────────────────────────────────────────────

interface ParticipantRow extends UserSummaryRow {
  status: ParticipantStatus;
  attendance_status: AttendanceStatus;
  joined_at: Date;
  waitlisted_at: Date | null;
  waitlist_position: string | number | null;
  sort_k: string;
}

const toParticipant = (row: ParticipantRow, organizerId: string | null): MeetupParticipant => ({
  ...toUserSummary(row),
  status: row.status,
  attendanceStatus: row.attendance_status,
  joinedAt: iso(row.joined_at) as string,
  waitlistedAt: iso(row.waitlisted_at),
  waitlistPosition: num(row.waitlist_position),
  isOrganizer: organizerId !== null && row.user_id === organizerId,
});

/**
 * People in a meetup with `status`, block-filtered for the viewer, inactive accounts hidden.
 * Signed up: by join time. Waitlisted: queue order, with the real position (counting people the
 * viewer cannot see). Keyset on (joined_at | waitlisted_at, user_id).
 */
export async function listMeetupParticipants(
  viewer: string,
  meetupId: string,
  status: ParticipantStatus,
  organizerId: string | null,
  { limit, cursor }: CursorParams,
  db: Queryable = { query }
): Promise<CursorPage<MeetupParticipant>> {
  const sortColumn = status === 'waitlisted' ? 'mp.waitlisted_at' : 'mp.joined_at';
  const result = await db.query<ParticipantRow>(
    `/* meetup:participants */ SELECT ${USER_SUMMARY_COLUMNS}, mp.status, mp.attendance_status, mp.joined_at,
            mp.waitlisted_at, mp.waitlist_position, ${cursorTimestampSql(sortColumn)} AS sort_k
     FROM (SELECT q.*, CASE WHEN q.status = 'waitlisted'
                         THEN row_number() OVER (PARTITION BY q.status ORDER BY q.waitlisted_at, q.user_id)
                       END AS waitlist_position
           FROM meetup_participants q WHERE q.meetup_id = $2) mp
     JOIN profiles p ON p.user_id = mp.user_id AND p.is_active
     ${USER_SUMMARY_JOIN}
     WHERE mp.status = $3
       AND ${blockedEitherWaySql('$1', 'mp.user_id')}
       AND ($4::timestamptz IS NULL OR (${sortColumn}, mp.user_id) > ($4::timestamptz, $5::uuid))
     ORDER BY ${sortColumn}, mp.user_id
     LIMIT $6`,
    [viewer, meetupId, status, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(
    result.rows,
    limit,
    (row) => toParticipant(row, organizerId),
    (row) => ({ k: row.sort_k, id: row.user_id })
  );
}

interface GuestRow {
  id: string;
  name: string;
  attendance_status: AttendanceStatus;
  added_by: string | null;
  created_at: Date;
}

export const toGuest = (row: GuestRow): MeetupGuest => ({
  id: row.id,
  name: row.name,
  attendanceStatus: row.attendance_status,
  addedBy: row.added_by,
  createdAt: iso(row.created_at) as string,
});

/** Guests, except those brought by someone blocked either way with the viewer. */
export async function listMeetupGuests(viewer: string, meetupId: string, db: Queryable = { query }): Promise<MeetupGuest[]> {
  const result = await db.query<GuestRow>(
    `/* meetup:guests */ SELECT mg.id, mg.name, mg.attendance_status, mg.added_by, mg.created_at
     FROM meetup_guests mg
     WHERE mg.meetup_id = $1
       AND (mg.added_by IS NULL OR ${blockedEitherWaySql('$2', 'mg.added_by')})
     ORDER BY mg.created_at, mg.id`,
    [meetupId, viewer]
  );
  return result.rows.map(toGuest);
}

// ── Detail ───────────────────────────────────────────────────────────────────────

export interface DetailRow extends MeetupSummaryRow {
  description: string | null;
  meeting_point_name: string | null;
  meeting_latitude: string | number | null;
  meeting_longitude: string | number | null;
  attributes: SportAttributes;
  instagram_url: string | null;
  facebook_url: string | null;
  strava_url: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  auto_closed_at: Date | null;
  cancelled_at: Date | null;
  cancellation_reason: string | null;
  created_at: Date;
  updated_at: Date;
  province_code: string;
  municipality_latitude: string | number;
  municipality_longitude: string | number;
  group_visibility: Visibility | null;
  show_join_confirmation: ShowJoinConfirmation | null;
  attendance_enabled: boolean | null;
  max_meetup_participants: number | null;
  route_id: string | null;
  route_slug: string | null;
  route_title: string | null;
}

export const MEETUP_DETAIL_COLUMNS = `${MEETUP_SUMMARY_COLUMNS},
       m.description, m.meeting_point_name, m.meeting_latitude, m.meeting_longitude, m.attributes,
       m.instagram_url, m.facebook_url, m.strava_url, m.started_at, m.finished_at, m.auto_closed_at,
       m.cancelled_at, m.cancellation_reason, m.created_at, m.updated_at,
       mmun.province_code, mmun.latitude AS municipality_latitude, mmun.longitude AS municipality_longitude,
       g.visibility AS group_visibility, g.show_join_confirmation, g.attendance_enabled,
       g.max_meetup_participants, r.id AS route_id, r.slug AS route_slug, r.title AS route_title`;

async function loadDetailRow(where: string, value: string): Promise<DetailRow | null> {
  const result = await query<DetailRow>(
    `/* meetup:detail */ SELECT ${MEETUP_DETAIL_COLUMNS}
     FROM meetups m
     ${MEETUP_JOIN}
     LEFT JOIN routes r ON r.id = m.route_id AND r.deleted_at IS NULL
     WHERE ${where}`,
    [value]
  );
  return result.rows[0] ?? null;
}

export function detailExtras(row: DetailRow) {
  return {
    description: row.description,
    meetingPointName: row.meeting_point_name,
    meetingLatitude: num(row.meeting_latitude),
    meetingLongitude: num(row.meeting_longitude),
    route: row.route_id ? { id: row.route_id, slug: row.route_slug ?? '', title: row.route_title ?? '' } : null,
    attributes: row.attributes ?? {},
    instagramUrl: row.instagram_url,
    facebookUrl: row.facebook_url,
    stravaUrl: row.strava_url,
    cancelledAt: iso(row.cancelled_at),
    cancellationReason: row.cancellation_reason,
  };
}

/**
 * id of the meetup's chat when `viewer` is a current member of it (`left_at IS NULL`), else
 * null — so the web can open `/private/chat/{id}` without walking the conversation list.
 */
export async function getMeetupConversationId(viewer: string, meetupId: string, db: Queryable = { query }): Promise<string | null> {
  const result = await db.query<{ id: string }>(
    `/* meetup:conversation */ SELECT c.id FROM conversations c
     JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2 AND cm.left_at IS NULL
     WHERE c.meetup_id = $1`,
    [meetupId, viewer]
  );
  return result.rows[0]?.id ?? null;
}

/** Full detail as `viewer` sees it; null when not visible (404). */
export async function getMeetupDetail(viewer: string, meetupId: string, now: Date = new Date()): Promise<MeetupDetail | null> {
  const access = await getMeetupAccess(viewer, meetupId);
  if (!access || !access.visible) return null;
  const row = await loadDetailRow('m.id = $1', meetupId);
  if (!row) return null;

  const [participants, guests, organizer, waitlistPosition, mine, conversationId] = await Promise.all([
    listMeetupParticipants(viewer, meetupId, 'signed_up', row.created_by, {
      limit: MEETUP_DETAIL_PARTICIPANTS,
      cursor: null,
    }),
    listMeetupGuests(viewer, meetupId),
    row.created_by && !access.blockedWithOrganizer ? getUserSummary(row.created_by) : Promise.resolve(null),
    access.myStatus === 'waitlisted' ? getWaitlistPosition({ query }, meetupId, viewer) : Promise.resolve(null),
    access.myStatus
      ? query<{ attendance_status: AttendanceStatus }>(
          '/* meetup:my-attendance */ SELECT attendance_status FROM meetup_participants WHERE meetup_id = $1 AND user_id = $2',
          [meetupId, viewer]
        )
      : Promise.resolve(null),
    getMeetupConversationId(viewer, meetupId),
  ]);

  const summary = toMeetupSummary({ ...row, my_status: access.myStatus }, viewer);
  const { group: _group, municipality: _municipality, ...rest } = summary;
  return {
    ...rest,
    municipality: {
      id: row.municipality_id,
      name: row.municipality_name,
      provinceCode: row.province_code,
      provinceName: row.province_name,
      latitude: Number(row.municipality_latitude),
      longitude: Number(row.municipality_longitude),
    },
    group: access.group
      ? {
          id: access.group.id,
          slug: access.group.slug,
          name: access.group.name,
          visibility: access.group.visibility,
          showJoinConfirmation: row.show_join_confirmation ?? 'ask',
          attendanceEnabled: access.group.attendanceEnabled,
          maxMeetupParticipants: access.group.maxMeetupParticipants,
          membership:
            access.memberStatus && access.memberRole ? { status: access.memberStatus, role: access.memberRole } : null,
        }
      : null,
    ...detailExtras(row),
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
    autoClosedAt: iso(row.auto_closed_at),
    // Hidden when blocked either way (the viewer then only sees the meetup because they are in it).
    organizer,
    participants: participants.items,
    guests,
    myAttendanceStatus: mine?.rows[0]?.attendance_status ?? null,
    myWaitlistPosition: waitlistPosition,
    permissions: getPermissions(access, now),
    conversationId,
    createdAt: iso(row.created_at) as string,
    updatedAt: iso(row.updated_at) as string,
  };
}

/** Public detail by id or slug: public meetups only (cancelled ones too, shown as such). */
export async function getPublicMeetup(idOrSlug: string, byId: boolean): Promise<PublicMeetupDetail | null> {
  const row = await loadDetailRow(`${byId ? 'm.id = $1::uuid' : 'm.slug = $1'} AND ${PUBLIC_MEETUP_SQL}`, idOrSlug);
  if (!row) return null;
  const images = await query<{ image_path_base: string }>(
    `/* meetup:public-images */ SELECT i.image_path_base FROM meetup_images i
     LEFT JOIN profiles p ON p.user_id = i.uploaded_by
     WHERE i.meetup_id = $1 AND (i.uploaded_by IS NULL OR p.is_active)
     ORDER BY i.created_at, i.id
     LIMIT $2`,
    [row.id, IMAGE_LIMITS.meetupPreview]
  );
  return { ...toPublicMeetupSummary(row), ...detailExtras(row), images: images.rows.map((r) => r.image_path_base) };
}

/** Slug syntax (slugifyMeetupTitle + `-` + 8 hex characters of the id). */
export const isMeetupSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 180 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
