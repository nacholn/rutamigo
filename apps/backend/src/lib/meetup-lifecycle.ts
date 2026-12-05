import { randomUUID } from 'node:crypto';
import {
  DEFAULT_MAX_MEETUP_PARTICIPANTS,
  MEETUP_PAYLOAD_KEYS,
  canStartMeetupAt,
  isAttendanceWindowOpen,
  parseMeetupPayload,
  slugifyMeetupTitle,
  type AttendanceStatus,
  type MeetupPayload,
  type MeetupStatus,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';
import { postMeetupSystemMessage, syncMeetupChatMembers } from './chat-membership';
import { query, withTransaction, type Queryable } from './db';
import { fieldFailure, meetupFailures, type MeetupFailure } from './meetup-errors';
import { meetupRef, participantIds, promoteWaitlist, type MeetupRef } from './meetup-participation';
import { attendanceEnabled, countSeats, getMeetupAccess, type MeetupAccess } from './meetups';
import { getGroupAccess } from './groups';
import { getMunicipality } from './municipalities';
import { activeSportSlugs } from './sports';
import { getProfileStates } from './users';

/**
 * Meetup lifecycle: create, edit, cancel / reactivate, start / finish and attendance.
 *
 * State machine: scheduled → in_progress (start) → finished (finish, or the auto-close worker);
 * scheduled → cancelled (cancel) → scheduled (reactivate, only while the start is ahead).
 * Users never hard-delete a meetup. Who manages a meetup: its organiser or the owner / admins of
 * its group (`MeetupAccess.canManage`).
 */

// ── Shared checks ────────────────────────────────────────────────────────────────

export interface GroupContext {
  max_meetup_participants: number;
  visibility: Visibility;
  sports: SportSlug[];
}

export async function getGroupContext(db: Queryable, groupId: string): Promise<GroupContext | null> {
  const result = await db.query<GroupContext>(
    `/* meetup:group-context */ SELECT g.max_meetup_participants, g.visibility,
            ARRAY(SELECT gs.sport FROM group_sports gs WHERE gs.group_id = g.id ORDER BY gs.sport) AS sports
     FROM groups g WHERE g.id = $1 AND g.is_active`,
    [groupId]
  );
  return result.rows[0] ?? null;
}

export async function routeExists(db: Queryable, routeId: string): Promise<boolean> {
  const result = await db.query(
    '/* meetup:route */ SELECT id FROM routes WHERE id = $1 AND is_published AND deleted_at IS NULL',
    [routeId]
  );
  return result.rows.length > 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isBlank = (v: unknown) => v === undefined || v === null || v === '';

/**
 * Block 12: a meetup on a route takes the route's distance, elevation gain and the estimated
 * time for the meetup's sport for every one of those fields the body leaves empty (what the
 * organiser typed always wins). Unknown / unpublished routes change nothing (routeExists rejects
 * them later). Returns a new body; the input is not modified.
 */
export async function prefillFromRoute(
  db: Queryable,
  body: Record<string, unknown>,
  sport: unknown = body.sport
): Promise<Record<string, unknown>> {
  if (typeof body.routeId !== 'string' || !UUID_RE.test(body.routeId)) return body;
  const fields = ['distanceKm', 'elevationGainM', 'estimatedMinutes'] as const;
  if (!fields.some((f) => isBlank(body[f]))) return body;
  const result = await db.query<{
    distance_km: string | number | null;
    elevation_gain_m: number | null;
    estimated_minutes: number | null;
  }>(
    `/* meetup:route-defaults */ SELECT r.distance_km, r.elevation_gain_m,
            (SELECT rs.estimated_minutes FROM route_sports rs WHERE rs.route_id = r.id AND rs.sport = $2) AS estimated_minutes
     FROM routes r WHERE r.id = $1 AND r.is_published AND r.deleted_at IS NULL`,
    [body.routeId.toLowerCase(), typeof sport === 'string' ? sport : null]
  );
  const route = result.rows[0];
  if (!route) return body;
  const values: Record<(typeof fields)[number], number | null> = {
    distanceKm: route.distance_km === null || route.distance_km === undefined ? null : Number(route.distance_km),
    elevationGainM: route.elevation_gain_m ?? null,
    estimatedMinutes: route.estimated_minutes ?? null,
  };
  const out = { ...body };
  for (const f of fields) if (isBlank(out[f]) && values[f] !== null) out[f] = values[f];
  return out;
}

/** Visibility from the group: private groups have private meetups; no group = public only. */
export function resolveVisibility(requested: Visibility | null, group: GroupContext | null): Visibility | MeetupFailure {
  if (!group) return requested === 'private' ? meetupFailures.field('visibility', 'group_required') : 'public';
  if (group.visibility === 'private') {
    return requested === 'public' ? meetupFailures.field('visibility', 'group_private') : 'private';
  }
  return requested ?? 'public';
}

/** The seat cap: default = the group's (DEFAULT_MAX_MEETUP_PARTICIPANTS without group), never above it. */
export function resolveCapacity(requested: number | null, group: GroupContext | null): number | MeetupFailure {
  const limit = group ? Number(group.max_meetup_participants) : DEFAULT_MAX_MEETUP_PARTICIPANTS;
  const value = requested ?? limit;
  return value > limit ? meetupFailures.field('maxParticipants', 'too_many', { max: limit }) : value;
}

const isFail = (v: unknown): v is MeetupFailure => typeof v === 'object' && v !== null && (v as MeetupFailure).ok === false;

// ── Create ───────────────────────────────────────────────────────────────────────

export type CreateResult = MeetupFailure | { ok: true; id: string; slug: string };

/**
 * Creates the meetup and signs the organiser up, in one transaction. With a group the creator
 * must be an active member, the group must practise the sport, and the cap defaults to (and can
 * not exceed) the group's max_meetup_participants. Without a group the meetup is personal and
 * public.
 */
export async function createMeetup(viewer: string, body: Record<string, unknown>, now: Date = new Date()): Promise<CreateResult> {
  const parsed = parseMeetupPayload(await prefillFromRoute({ query }, body), { now, requireFuture: true });
  if (!parsed.ok) return fieldFailure(parsed);
  const p = parsed.value;
  return withTransaction((client) => createMeetupInTx(client, viewer, p));
}

/**
 * The checks and inserts of createMeetup inside the caller's transaction (also used by the
 * admin JSON import, which passes a fixed slug). `viewer` is the organiser.
 */
export async function createMeetupInTx(
  client: Queryable,
  viewer: string,
  p: MeetupPayload,
  options: { slug?: string } = {}
): Promise<CreateResult> {
  const profile = (await getProfileStates([viewer], client)).get(viewer);
  if (!profile) return meetupFailures.noProfile();
  if (!(await activeSportSlugs([p.sport])).has(p.sport)) return meetupFailures.field('sport', 'invalid');
  if (!(await getMunicipality(p.municipalityId))) return meetupFailures.field('municipalityId', 'not_found');
  if (p.routeId && !(await routeExists(client, p.routeId))) return meetupFailures.field('routeId', 'not_found');

  let group: GroupContext | null = null;
  if (p.groupId) {
    const access = await getGroupAccess(viewer, p.groupId, client);
    if (!access || !access.visible) return meetupFailures.field('groupId', 'not_found');
    if (access.myStatus !== 'active') {
      return meetupFailures.forbidden('group_membership_required', { groupId: access.id, groupSlug: access.slug });
    }
    group = await getGroupContext(client, p.groupId);
    if (!group) return meetupFailures.field('groupId', 'not_found');
    if (!group.sports.includes(p.sport)) return meetupFailures.field('sport', 'not_in_group');
  }

  const visibility = resolveVisibility(p.visibility, group);
  if (isFail(visibility)) return visibility;
  const capacity = resolveCapacity(p.maxParticipants, group);
  if (isFail(capacity)) return capacity;

  const id = randomUUID();
  const slug = options.slug ?? `${slugifyMeetupTitle(p.title)}-${id.slice(0, 8)}`;
  await client.query(
    `/* meetup:insert */ INSERT INTO meetups (
       id, sport, discipline, group_id, route_id, created_by, title, slug, description,
       starts_at, timezone, municipality_id, meeting_point_name, meeting_latitude, meeting_longitude,
       distance_km, elevation_gain_m, estimated_minutes, level, pace_min_sec_per_km, pace_max_sec_per_km,
       attributes, max_participants, visibility, instagram_url, facebook_url, strava_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21,
             $22::jsonb, $23, $24, $25, $26, $27)`,
    [
      id,
      p.sport,
      p.discipline,
      p.groupId,
      p.routeId,
      viewer,
      p.title,
      slug,
      p.description,
      p.startsAt,
      p.timezone,
      p.municipalityId,
      p.meetingPointName,
      p.meetingLatitude,
      p.meetingLongitude,
      p.distanceKm,
      p.elevationGainM,
      p.estimatedMinutes,
      p.level,
      p.paceMinSecPerKm,
      p.paceMaxSecPerKm,
      JSON.stringify(p.attributes),
      capacity,
      visibility,
      p.instagramUrl,
      p.facebookUrl,
      p.stravaUrl,
    ]
  );
  await client.query(
    `/* meetup:organizer-rsvp */ INSERT INTO meetup_participants (meetup_id, user_id, status) VALUES ($1, $2, 'signed_up')`,
    [id, viewer]
  );
  // The meetup's chat: organiser + the group's owner / admins.
  await syncMeetupChatMembers(client, [id], null, { create: true });
  return { ok: true, id, slug };
}

// ── Update ───────────────────────────────────────────────────────────────────────

interface CurrentRow {
  sport: SportSlug;
  discipline: string | null;
  group_id: string | null;
  route_id: string | null;
  title: string;
  description: string | null;
  starts_at: Date;
  timezone: string;
  municipality_id: string;
  meeting_point_name: string | null;
  meeting_latitude: string | number | null;
  meeting_longitude: string | number | null;
  distance_km: string | number | null;
  elevation_gain_m: number | null;
  estimated_minutes: number | null;
  level: string | null;
  pace_min_sec_per_km: number | null;
  pace_max_sec_per_km: number | null;
  attributes: Record<string, unknown>;
  max_participants: number | null;
  visibility: Visibility;
  instagram_url: string | null;
  facebook_url: string | null;
  strava_url: string | null;
}

const n = (v: string | number | null) => (v === null ? null : Number(v));

/** The stored meetup as parseMeetupPayload input. */
const currentAsInput = (c: CurrentRow): Record<string, unknown> => ({
  sport: c.sport,
  discipline: c.discipline,
  groupId: c.group_id,
  routeId: c.route_id,
  title: c.title,
  description: c.description,
  startsAt: new Date(c.starts_at).toISOString(),
  timezone: c.timezone,
  municipalityId: c.municipality_id,
  meetingPointName: c.meeting_point_name,
  meetingLatitude: n(c.meeting_latitude),
  meetingLongitude: n(c.meeting_longitude),
  distanceKm: n(c.distance_km),
  elevationGainM: c.elevation_gain_m,
  estimatedMinutes: c.estimated_minutes,
  level: c.level,
  paceMinSecPerKm: c.pace_min_sec_per_km,
  paceMaxSecPerKm: c.pace_max_sec_per_km,
  attributes: c.attributes,
  maxParticipants: c.max_participants,
  visibility: c.visibility,
  instagramUrl: c.instagram_url,
  facebookUrl: c.facebook_url,
  stravaUrl: c.strava_url,
});

/** What changed that participants must hear about. */
export type MeetupChange = 'startsAt' | 'municipality' | 'meetingPoint';

function changesBetween(before: Record<string, unknown>, after: MeetupPayload): MeetupChange[] {
  const changes: MeetupChange[] = [];
  if (Date.parse(String(before.startsAt)) !== Date.parse(after.startsAt)) changes.push('startsAt');
  if (before.municipalityId !== after.municipalityId) changes.push('municipality');
  if (
    (before.meetingPointName ?? null) !== after.meetingPointName ||
    (before.meetingLatitude ?? null) !== after.meetingLatitude ||
    (before.meetingLongitude ?? null) !== after.meetingLongitude
  ) {
    changes.push('meetingPoint');
  }
  return changes;
}

export type UpdateResult =
  | MeetupFailure
  | { ok: true; meetup: MeetupRef; changes: MeetupChange[]; notify: string[]; promoted: string[] };

/**
 * PATCH: the stored meetup merged with the body is validated as a whole (parseMeetupPayload),
 * so every create rule applies. Sport and group cannot change (400 immutable). Only while
 * scheduled (409 meetup_not_editable). The date may not move into the past. The cap may not
 * drop below the seats already taken (400 below_occupied, nobody is pushed to the waitlist);
 * raising it promotes the waitlist. Changing the date, town or meeting point notifies everyone
 * else in the meetup (`meetup_updated` with `data.changes`). An occurrence of a series is
 * detached by its first edit ("only this one"): later series edits leave it alone.
 */
export async function updateMeetup(
  viewer: string,
  meetupId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
  { asAdmin = false }: AdminOption = {}
): Promise<UpdateResult> {
  return withTransaction(async (client) => {
    const access = await lockForManager(client, viewer, meetupId, asAdmin);
    if (isFail(access)) return access;
    if (access.status !== 'scheduled') return meetupFailures.conflict('meetup_not_editable', { status: access.status });

    const current = await client.query<CurrentRow>(
      `/* meetup:current */ SELECT sport, discipline, group_id, route_id, title, description, starts_at, timezone,
              municipality_id, meeting_point_name, meeting_latitude, meeting_longitude, distance_km,
              elevation_gain_m, estimated_minutes, level, pace_min_sec_per_km, pace_max_sec_per_km,
              attributes, max_participants, visibility, instagram_url, facebook_url, strava_url
       FROM meetups WHERE id = $1`,
      [meetupId]
    );
    const row = current.rows[0];
    if (!row) return meetupFailures.notFound();
    const before = currentAsInput(row);

    if (body.sport !== undefined && body.sport !== row.sport) return meetupFailures.field('sport', 'immutable');
    if (body.groupId !== undefined && (body.groupId || null) !== row.group_id) {
      return meetupFailures.field('groupId', 'immutable');
    }
    if (body.maxParticipants === null) return meetupFailures.field('maxParticipants', 'invalid');

    let merged: Record<string, unknown> = { ...before };
    for (const key of MEETUP_PAYLOAD_KEYS) if (body[key] !== undefined) merged[key] = body[key];
    if (body.routeId !== undefined && (body.routeId || null) !== row.route_id) {
      merged = await prefillFromRoute(client, merged, row.sport);
    }
    const startsAtChanged =
      body.startsAt !== undefined && Date.parse(String(body.startsAt)) !== new Date(row.starts_at).getTime();
    const parsed = parseMeetupPayload(merged, { now, requireFuture: startsAtChanged });
    if (!parsed.ok) return fieldFailure(parsed);
    const p = parsed.value;

    if (p.municipalityId !== row.municipality_id && !(await getMunicipality(p.municipalityId))) {
      return meetupFailures.field('municipalityId', 'not_found');
    }
    if (p.routeId && p.routeId !== row.route_id && !(await routeExists(client, p.routeId))) {
      return meetupFailures.field('routeId', 'not_found');
    }
    const group = row.group_id ? await getGroupContext(client, row.group_id) : null;
    const visibility =
      body.visibility === undefined ? row.visibility : resolveVisibility(p.visibility, row.group_id ? group : null);
    if (isFail(visibility)) return visibility;

    let capacity = row.max_participants;
    if (body.maxParticipants !== undefined && p.maxParticipants !== row.max_participants) {
      const requested = resolveCapacity(p.maxParticipants, group);
      if (isFail(requested)) return requested;
      const seats = await countSeats(client, meetupId);
      const occupied = seats.signedUp + seats.guests;
      if (requested < occupied) return meetupFailures.field('maxParticipants', 'below_occupied', { occupied });
      capacity = requested;
    }

    await client.query(
      `/* meetup:update */ UPDATE meetups SET
         discipline = $2, route_id = $3, title = $4, description = $5, starts_at = $6, timezone = $7,
         municipality_id = $8, meeting_point_name = $9, meeting_latitude = $10, meeting_longitude = $11,
         distance_km = $12, elevation_gain_m = $13, estimated_minutes = $14, level = $15,
         pace_min_sec_per_km = $16, pace_max_sec_per_km = $17, attributes = $18::jsonb,
         max_participants = $19, visibility = $20, instagram_url = $21, facebook_url = $22, strava_url = $23,
         series_detached = (series_detached OR series_id IS NOT NULL)
       WHERE id = $1`,
      [
        meetupId,
        p.discipline,
        p.routeId,
        p.title,
        p.description,
        p.startsAt,
        p.timezone,
        p.municipalityId,
        p.meetingPointName,
        p.meetingLatitude,
        p.meetingLongitude,
        p.distanceKm,
        p.elevationGainM,
        p.estimatedMinutes,
        p.level,
        p.paceMinSecPerKm,
        p.paceMaxSecPerKm,
        JSON.stringify(p.attributes),
        capacity,
        visibility,
        p.instagramUrl,
        p.facebookUrl,
        p.stravaUrl,
      ]
    );

    const raised = capacity === null || (row.max_participants !== null && capacity > row.max_participants);
    const promoted = raised ? await promoteWaitlist(client, meetupId, capacity) : [];
    const changes = changesBetween(before, p);
    const notify = changes.length > 0 ? await participantIds(client, meetupId, viewer) : [];
    const meetup = { ...meetupRef(access), title: p.title, startsAt: p.startsAt };
    return { ok: true, meetup, changes, notify, promoted };
  });
}

// ── Cancel / reactivate ──────────────────────────────────────────────────────────

export type StatusChangeResult =
  | MeetupFailure
  | { ok: true; meetup: MeetupRef; status: MeetupStatus; changed: boolean; notify: string[] };

/** `asAdmin` (webadmin): any meetup, whoever organises it and whatever its visibility. */
export interface AdminOption {
  asAdmin?: boolean;
}

async function lockForManager(
  client: Queryable,
  viewer: string,
  meetupId: string,
  asAdmin = false
): Promise<MeetupAccess | MeetupFailure> {
  const access = await getMeetupAccess(viewer, meetupId, client, { forUpdate: true });
  if (!access || (!asAdmin && !access.visible)) return meetupFailures.notFound();
  if (!asAdmin && !access.canManage) return meetupFailures.notManager();
  return access;
}

/**
 * Cancels a scheduled meetup with a reason (kept with its sign-ups and comments). Cancelling it
 * again only edits the reason and notifies nobody. Started / finished → 409 not_cancellable.
 */
export async function cancelMeetup(
  viewer: string,
  meetupId: string,
  reason: string,
  { asAdmin = false }: AdminOption = {}
): Promise<StatusChangeResult> {
  return withTransaction(async (client) => {
    const access = await lockForManager(client, viewer, meetupId, asAdmin);
    if (isFail(access)) return access;
    const meetup = meetupRef(access);

    if (access.status === 'cancelled') {
      await client.query('/* meetup:cancel-reason */ UPDATE meetups SET cancellation_reason = $2 WHERE id = $1', [
        meetupId,
        reason,
      ]);
      return { ok: true, meetup, status: 'cancelled', changed: false, notify: [] };
    }
    if (access.status !== 'scheduled') return meetupFailures.conflict('not_cancellable', { status: access.status });

    await client.query(
      `/* meetup:cancel */ UPDATE meetups
          SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = $2, cancellation_reason = $3
        WHERE id = $1`,
      [meetupId, viewer, reason]
    );
    // The chat stays (members keep reading) but becomes read-only, with a system message.
    await postMeetupSystemMessage(client, [meetupId], 'meetup_cancelled', { reason });
    const notify = await participantIds(client, meetupId, viewer);
    return { ok: true, meetup, status: 'cancelled', changed: true, notify };
  });
}

/** Puts a cancelled meetup back on, only while its start is still ahead (409 meetup_in_past). */
export async function reactivateMeetup(
  viewer: string,
  meetupId: string,
  now: Date = new Date(),
  { asAdmin = false }: AdminOption = {}
): Promise<StatusChangeResult> {
  return withTransaction(async (client) => {
    const access = await lockForManager(client, viewer, meetupId, asAdmin);
    if (isFail(access)) return access;
    const meetup = meetupRef(access);

    if (access.status === 'scheduled') return { ok: true, meetup, status: 'scheduled', changed: false, notify: [] };
    if (access.status !== 'cancelled') return meetupFailures.conflict('not_cancelled', { status: access.status });
    if (access.startsAt.getTime() <= now.getTime()) return meetupFailures.conflict('meetup_in_past');

    await client.query(
      `/* meetup:reactivate */ UPDATE meetups
          SET status = 'scheduled', cancelled_at = NULL, cancelled_by = NULL, cancellation_reason = NULL
        WHERE id = $1`,
      [meetupId]
    );
    await postMeetupSystemMessage(client, [meetupId], 'meetup_reactivated');
    const notify = await participantIds(client, meetupId, viewer);
    return { ok: true, meetup, status: 'scheduled', changed: true, notify };
  });
}

// ── Start / finish ───────────────────────────────────────────────────────────────

export type RunResult =
  | MeetupFailure
  | { ok: true; status: MeetupStatus; startedAt: string | null; finishedAt: string | null; changed: boolean };

/** Marks attendance of signed-up people and guests from `from` to `to`. */
async function moveAttendance(client: Queryable, meetupId: string, from: AttendanceStatus, to: AttendanceStatus) {
  await client.query(
    `/* meetup:attendance-bulk */ UPDATE meetup_participants
        SET attendance_status = $3, attendance_updated_at = NOW()
      WHERE meetup_id = $1 AND status = 'signed_up' AND attendance_status = $2`,
    [meetupId, from, to]
  );
  await client.query(
    `/* meetup:attendance-bulk-guests */ UPDATE meetup_guests SET attendance_status = $3
      WHERE meetup_id = $1 AND attendance_status = $2`,
    [meetupId, from, to]
  );
}

const times = (row: { started_at: Date | null; finished_at: Date | null } | undefined) => ({
  startedAt: row?.started_at ? new Date(row.started_at).toISOString() : null,
  finishedAt: row?.finished_at ? new Date(row.finished_at).toISOString() : null,
});

/**
 * "We're off": scheduled → in_progress (not earlier than ATTENDANCE_OPENS_HOURS_BEFORE the
 * start, 409 too_early). With attendance on, the roll call is closed as in Bicicita: present →
 * completed and still-unmarked → no_show. Repeating it changes nothing.
 */
export async function startMeetup(viewer: string, meetupId: string, now: Date = new Date()): Promise<RunResult> {
  return withTransaction(async (client) => {
    const access = await lockForManager(client, viewer, meetupId);
    if (isFail(access)) return access;
    if (access.status === 'cancelled') return meetupFailures.conflict('meetup_cancelled');
    if (access.status === 'finished') return meetupFailures.conflict('meetup_finished');
    if (access.status === 'in_progress') {
      return {
        ok: true,
        status: 'in_progress',
        ...times({ started_at: access.startedAt, finished_at: null }),
        changed: false,
      };
    }
    if (!canStartMeetupAt(access.startsAt, now)) return meetupFailures.conflict('too_early');

    const updated = await client.query<{ started_at: Date; finished_at: Date | null }>(
      `/* meetup:start */ UPDATE meetups SET status = 'in_progress', started_at = $2::timestamptz
       WHERE id = $1 RETURNING started_at, finished_at`,
      [meetupId, now.toISOString()]
    );
    if (attendanceEnabled(access)) {
      // Order matters: promote the present first, then close out the unmarked.
      await moveAttendance(client, meetupId, 'present', 'completed');
      await moveAttendance(client, meetupId, 'signed_up', 'no_show');
    }
    return { ok: true, status: 'in_progress', ...times(updated.rows[0]), changed: true };
  });
}

/** "We're back": → finished (started_at back-filled). Repeating it changes nothing. */
export async function finishMeetup(viewer: string, meetupId: string, now: Date = new Date()): Promise<RunResult> {
  return withTransaction(async (client) => {
    const access = await lockForManager(client, viewer, meetupId);
    if (isFail(access)) return access;
    if (access.status === 'cancelled') return meetupFailures.conflict('meetup_cancelled');
    if (access.status === 'finished') {
      return {
        ok: true,
        status: 'finished',
        ...times({ started_at: access.startedAt, finished_at: access.finishedAt }),
        changed: false,
      };
    }
    if (access.status === 'scheduled' && !canStartMeetupAt(access.startsAt, now)) {
      return meetupFailures.conflict('too_early');
    }
    const updated = await client.query<{ started_at: Date; finished_at: Date }>(
      `/* meetup:finish */ UPDATE meetups
          SET status = 'finished', started_at = COALESCE(started_at, $2::timestamptz), finished_at = $2::timestamptz
        WHERE id = $1 RETURNING started_at, finished_at`,
      [meetupId, now.toISOString()]
    );
    if (attendanceEnabled(access)) await moveAttendance(client, meetupId, 'present', 'completed');
    return { ok: true, status: 'finished', ...times(updated.rows[0]), changed: true };
  });
}

// ── Attendance ───────────────────────────────────────────────────────────────────

export type AttendanceTarget = { userId: string } | { guestId: string };

export type AttendanceResult =
  | MeetupFailure
  | { ok: true; userId: string | null; guestId: string | null; attendanceStatus: AttendanceStatus };

/**
 * Roll call for one signed-up participant or guest (organiser / group admins). Only when
 * attendance is on (no group, or the group has it: 403 attendance_disabled), not cancelled, and
 * inside the window (ATTENDANCE_OPENS_HOURS_BEFORE the start … ATTENDANCE_WINDOW_HOURS after
 * it: 409 attendance_window_closed). Waitlisted people have no seat: 409 participant_waitlisted.
 */
export async function setAttendance(
  viewer: string,
  meetupId: string,
  target: AttendanceTarget,
  status: AttendanceStatus,
  now: Date = new Date()
): Promise<AttendanceResult> {
  return withTransaction(async (client) => {
    const access = await lockForManager(client, viewer, meetupId);
    if (isFail(access)) return access;
    if (!attendanceEnabled(access)) return meetupFailures.forbidden('attendance_disabled');
    if (access.status === 'cancelled') return meetupFailures.conflict('meetup_cancelled');
    if (!isAttendanceWindowOpen(access.startsAt, access.startedAt, now)) {
      return meetupFailures.conflict('attendance_window_closed');
    }

    if ('userId' in target) {
      const current = await client.query<{ status: string }>(
        '/* meetup:participant */ SELECT status FROM meetup_participants WHERE meetup_id = $1 AND user_id = $2',
        [meetupId, target.userId]
      );
      const row = current.rows[0];
      if (!row) return meetupFailures.missing('participant_not_found');
      if (row.status === 'waitlisted') return meetupFailures.conflict('participant_waitlisted');
      await client.query(
        `/* meetup:attendance */ UPDATE meetup_participants
            SET attendance_status = $3, attendance_updated_at = NOW()
          WHERE meetup_id = $1 AND user_id = $2`,
        [meetupId, target.userId, status]
      );
      return { ok: true, userId: target.userId, guestId: null, attendanceStatus: status };
    }

    const updated = await client.query(
      '/* meetup:guest-attendance */ UPDATE meetup_guests SET attendance_status = $3 WHERE id = $2 AND meetup_id = $1',
      [meetupId, target.guestId, status]
    );
    if ((updated.rowCount ?? 0) === 0) return meetupFailures.missing('guest_not_found');
    return { ok: true, userId: null, guestId: target.guestId, attendanceStatus: status };
  });
}
