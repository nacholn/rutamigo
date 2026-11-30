import {
  SERIES_DETAIL_OCCURRENCES,
  SERIES_RECURRENCE_KEYS,
  SERIES_TEMPLATE_KEYS,
  addDays,
  describeRule,
  isGroupManager,
  isOccurrenceDate,
  localDateInZone,
  nextOccurrences,
  occurrenceInstant,
  parseSeriesEndsOn,
  parseSeriesPayload,
  parseSeriesRecurrence,
  parseSeriesTemplate,
  slugifyMeetupTitle,
  type CursorPage,
  type DisciplineSlug,
  type GroupMemberStatus,
  type GroupRole,
  type IsoWeekday,
  type Level,
  type MeetupSeriesApplied,
  type MeetupSeriesDetail,
  type MeetupSeriesOccurrenceItem,
  type MeetupSeriesRule,
  type MeetupSeriesSummary,
  type MeetupSeriesTemplateView,
  type MeetupStatus,
  type SeriesCancelReason,
  type SeriesFrequency,
  type SportAttributes,
  type SportSlug,
  type Visibility,
} from '@rutamigo/config';
import { postMeetupSystemMessage, syncMeetupChatMembers } from './chat-membership';
import { query, withTransaction, type Queryable } from './db';
import { blockedEitherWaySql } from './blocks';
import { getGroupAccess } from './groups';
import { meetupFailures, type MeetupFailure } from './meetup-errors';
import {
  getGroupContext,
  prefillFromRoute,
  resolveCapacity,
  resolveVisibility,
  routeExists,
  type MeetupChange,
} from './meetup-lifecycle';
import { participantIds, promoteWaitlist, type MeetupRef } from './meetup-participation';
import { toCounts } from './meetups';
import { getMunicipality } from './municipalities';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import { activeSportSlugs } from './sports';
import { getProfileStates, getUserSummary, iso } from './users';

/**
 * Recurring meetups ("citas fijas", Block 5). A series lives inside a group and holds a meetup
 * template plus a weekly rule (see @rutamigo/config meetup-series.ts). Occurrences are ordinary
 * meetups with `series_id` + `series_occurrence_date`, materialised `horizon_days` ahead by
 * `generateSeriesOccurrences` (called on create / edit / resume and, from Block 6, by the
 * worker). UNIQUE (series_id, series_occurrence_date) + ON CONFLICT DO NOTHING keeps it
 * idempotent.
 *
 * Who: owner / admins (active) of an active group create and manage series; active members see
 * the active ones. Every write locks the series (advisory lock `meetup-series:<id>`, then the row
 * FOR UPDATE) so edits and generation are serialised.
 *
 * SQL statements carry a leading `/* series:<name> *\/` tag so tests can recognise them.
 */

// ── Rows ─────────────────────────────────────────────────────────────────────────

export interface SeriesRow {
  id: string;
  group_id: string;
  created_by: string | null;
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  route_id: string | null;
  title: string;
  description: string | null;
  municipality_id: string;
  meeting_point_name: string | null;
  meeting_latitude: string | number | null;
  meeting_longitude: string | number | null;
  distance_km: string | number | null;
  elevation_gain_m: number | null;
  estimated_minutes: number | null;
  level: Level | null;
  pace_min_sec_per_km: number | null;
  pace_max_sec_per_km: number | null;
  attributes: SportAttributes;
  max_participants: number | null;
  visibility: Visibility;
  instagram_url: string | null;
  facebook_url: string | null;
  strava_url: string | null;
  frequency: SeriesFrequency;
  interval_weeks: number;
  weekdays: number[];
  local_time: string;
  timezone: string;
  starts_on: string;
  ends_on: string | null;
  horizon_days: number;
  is_active: boolean;
  paused_at: Date | null;
  created_at: Date;
  updated_at: Date;
  group_slug: string;
  group_name: string;
  group_active: boolean;
  group_visibility: Visibility;
  group_max_participants: number;
  member_role: GroupRole | null;
  member_status: GroupMemberStatus | null;
  creator_active: boolean;
  blocked_with_creator: boolean;
  municipality_name: string;
  province_name: string;
  route_slug: string | null;
  route_title: string | null;
  next_id?: string | null;
  next_slug?: string | null;
  next_starts_at?: Date | null;
  cursor_k?: string;
}

const SERIES_COLUMNS = `s.id, s.group_id, s.created_by, s.sport, s.discipline, s.route_id, s.title, s.description,
       s.municipality_id, s.meeting_point_name, s.meeting_latitude, s.meeting_longitude, s.distance_km,
       s.elevation_gain_m, s.estimated_minutes, s.level, s.pace_min_sec_per_km, s.pace_max_sec_per_km,
       s.attributes, s.max_participants, s.visibility, s.instagram_url, s.facebook_url, s.strava_url,
       s.frequency, s.interval_weeks, s.weekdays, to_char(s.local_time, 'HH24:MI') AS local_time, s.timezone,
       s.starts_on, s.ends_on, s.horizon_days, s.is_active, s.paused_at, s.created_at, s.updated_at,
       g.slug AS group_slug, g.name AS group_name, g.is_active AS group_active, g.visibility AS group_visibility,
       g.max_meetup_participants AS group_max_participants,
       gm.role AS member_role, gm.status AS member_status,
       (cp.is_active IS TRUE AND cm.status = 'active') AS creator_active,
       (s.created_by IS NOT NULL AND $2::uuid IS NOT NULL AND s.created_by <> $2::uuid
        AND NOT ${blockedEitherWaySql('$2', 's.created_by')}) AS blocked_with_creator,
       mun.name AS municipality_name, mun.province_name, r.slug AS route_slug, r.title AS route_title`;

const SERIES_JOINS = `JOIN groups g ON g.id = s.group_id
     JOIN municipalities mun ON mun.id = s.municipality_id
     LEFT JOIN routes r ON r.id = s.route_id AND r.deleted_at IS NULL
     LEFT JOIN group_members gm ON gm.group_id = s.group_id AND gm.user_id = $2::uuid
     LEFT JOIN profiles cp ON cp.user_id = s.created_by
     LEFT JOIN group_members cm ON cm.group_id = s.group_id AND cm.user_id = s.created_by`;

/** The series as `viewer` (null = the worker) relates to it. */
async function loadSeries(
  db: Queryable,
  seriesId: string,
  viewer: string | null,
  { forUpdate = false } = {}
): Promise<SeriesRow | null> {
  const result = await db.query<SeriesRow>(
    `/* series:row */ SELECT ${SERIES_COLUMNS}
     FROM meetup_series s
     ${SERIES_JOINS}
     WHERE s.id = $1${forUpdate ? '\n     FOR UPDATE OF s' : ''}`,
    [seriesId, viewer]
  );
  return result.rows[0] ?? null;
}

/** Serialises every write on a series (edits, pause, end and generation). */
async function lockSeries(db: Queryable, seriesId: string): Promise<void> {
  await db.query('/* series:lock */ SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`meetup-series:${seriesId}`]);
}

async function tryLockSeries(db: Queryable, seriesId: string): Promise<boolean> {
  const result = await db.query<{ locked: boolean }>(
    '/* series:try-lock */ SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS locked',
    [`meetup-series:${seriesId}`]
  );
  return result.rows[0]?.locked === true;
}

const num = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

export const toRule = (row: SeriesRow): MeetupSeriesRule => ({
  frequency: row.frequency,
  intervalWeeks: Number(row.interval_weeks),
  weekdays: [...row.weekdays].map(Number).sort((a, b) => a - b) as IsoWeekday[],
  localTime: String(row.local_time).slice(0, 5),
  timezone: row.timezone,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
});

interface SeriesAccess {
  canManage: boolean;
  visible: boolean;
}

/** Managers (owner / admin, active, group active) see every series; members the active ones. */
function seriesAccess(row: SeriesRow): SeriesAccess {
  const member = row.group_active && row.member_status === 'active';
  const canManage = member && isGroupManager(row.member_role);
  return { canManage, visible: canManage || (member && row.is_active && !row.blocked_with_creator) };
}

/** Seat cap and visibility each occurrence gets (the group's rules win if they changed). */
const occurrenceCapacity = (row: SeriesRow): number => {
  const groupCap = Number(row.group_max_participants);
  return row.max_participants === null ? groupCap : Math.min(Number(row.max_participants), groupCap);
};
const occurrenceVisibility = (row: SeriesRow): Visibility =>
  row.group_visibility === 'private' ? 'private' : row.visibility;

// ── Generation ───────────────────────────────────────────────────────────────────

/** Whether the series may produce occurrences right now. */
const canGenerate = (row: SeriesRow) => row.is_active && row.group_active && row.created_by !== null && row.creator_active;

/**
 * Inserts the missing occurrences of a LOCKED series from today (series zone) to today +
 * horizon_days, skipping those that already started. Each new meetup copies the template,
 * `created_by` = the series' creator, who is signed up in the same statement (as in normal
 * creation). Returns the new meetup ids.
 */
async function generateLocked(db: Queryable, row: SeriesRow, now: Date): Promise<string[]> {
  if (!canGenerate(row)) return [];
  const today = localDateInZone(now, row.timezone);
  const occurrences = nextOccurrences(toRule(row), today, addDays(today, Number(row.horizon_days)), { after: now });
  if (occurrences.length === 0) return [];

  const inserted = await db.query<{ id: string }>(
    `/* series:generate */ WITH occ AS (
       SELECT gen_random_uuid() AS id, u.d, u.s FROM unnest($2::date[], $3::timestamptz[]) AS u(d, s)
     ), ins AS (
       INSERT INTO meetups (
         id, sport, discipline, group_id, route_id, created_by, title, slug, description,
         starts_at, timezone, municipality_id, meeting_point_name, meeting_latitude, meeting_longitude,
         distance_km, elevation_gain_m, estimated_minutes, level, pace_min_sec_per_km, pace_max_sec_per_km,
         attributes, max_participants, visibility, instagram_url, facebook_url, strava_url,
         series_id, series_occurrence_date)
       SELECT occ.id, s.sport, s.discipline, s.group_id, s.route_id, s.created_by, s.title,
              $4::text || '-' || left(occ.id::text, 8), s.description,
              occ.s, s.timezone, s.municipality_id, s.meeting_point_name, s.meeting_latitude, s.meeting_longitude,
              s.distance_km, s.elevation_gain_m, s.estimated_minutes, s.level, s.pace_min_sec_per_km,
              s.pace_max_sec_per_km, s.attributes, $5::int, $6::text, s.instagram_url, s.facebook_url, s.strava_url,
              s.id, occ.d
       FROM occ CROSS JOIN meetup_series s
       WHERE s.id = $1
       ON CONFLICT (series_id, series_occurrence_date) DO NOTHING
       RETURNING id, created_by
     ), organiser AS (
       INSERT INTO meetup_participants (meetup_id, user_id, status)
       SELECT id, created_by, 'signed_up' FROM ins
     )
     SELECT id FROM ins`,
    [
      row.id,
      occurrences.map((o) => o.occurrenceDate),
      occurrences.map((o) => o.startsAt),
      slugifyMeetupTitle(row.title),
      occurrenceCapacity(row),
      occurrenceVisibility(row),
    ]
  );
  await db.query('/* series:generated-at */ UPDATE meetup_series SET last_generated_at = $2::timestamptz WHERE id = $1', [
    row.id,
    now.toISOString(),
  ]);
  const ids = inserted.rows.map((r) => r.id);
  // A chat per new occurrence: organiser + the group's owner / admins.
  await syncMeetupChatMembers(db, ids, null, { create: true });
  return ids;
}

export interface SeriesGenerationResult {
  /** Active series in active groups that were considered. */
  series: number;
  /** Locked by someone else (another worker or an edit): left for the next run. */
  skipped: number;
  created: number;
  meetupIds: string[];
}

/**
 * For the worker (Block 6; no cron here): materialises the missing occurrences of every active
 * series of an active group (or just `seriesId`). Idempotent and safe with several instances:
 * each series is handled in its own transaction under a try-advisory-lock (busy → skipped).
 * Paused series, deactivated groups, ended series and series whose creator is no longer an
 * active member with an active account generate nothing.
 */
export async function generateSeriesOccurrences(
  now: Date = new Date(),
  { seriesId = null }: { seriesId?: string | null } = {}
): Promise<SeriesGenerationResult> {
  const candidates = await query<{ id: string }>(
    `/* series:candidates */ SELECT s.id FROM meetup_series s
     JOIN groups g ON g.id = s.group_id
     WHERE s.is_active AND g.is_active
       AND (s.ends_on IS NULL OR s.ends_on >= ($1::timestamptz AT TIME ZONE s.timezone)::date)
       AND ($2::uuid IS NULL OR s.id = $2::uuid)
     ORDER BY s.id`,
    [now.toISOString(), seriesId]
  );
  const result: SeriesGenerationResult = { series: candidates.rows.length, skipped: 0, created: 0, meetupIds: [] };
  for (const { id } of candidates.rows) {
    const ids = await withTransaction(async (client) => {
      if (!(await tryLockSeries(client, id))) return null;
      const row = await loadSeries(client, id, null, { forUpdate: true });
      return row ? generateLocked(client, row, now) : [];
    });
    if (ids === null) result.skipped++;
    else {
      result.created += ids.length;
      result.meetupIds.push(...ids);
    }
  }
  return result;
}

// ── Create ───────────────────────────────────────────────────────────────────────

export type CreateSeriesResult = MeetupFailure | { ok: true; id: string; created: number };

/**
 * POST: group owner / admins only (403 group_manager_required). Same template rules as a
 * meetup (sport practised by the group, cap ≤ group cap, private group ⇒ private). The first
 * occurrences are generated in the same transaction. A template with a `routeId` takes the
 * route's distance / elevation / estimated time for its sport where it leaves them empty
 * (`prefillFromRoute`, as for a meetup).
 */
export async function createSeries(
  viewer: string,
  body: Record<string, unknown>,
  now: Date = new Date()
): Promise<CreateSeriesResult> {
  const input = isPlainObject(body.template)
    ? { ...body, template: await prefillFromRoute({ query }, body.template as Record<string, unknown>) }
    : body;
  const parsed = parseSeriesPayload(input, { now });
  if (!parsed.ok) return meetupFailures.field(parsed.field, parsed.code);
  const { groupId, template: t, recurrence: r } = parsed.value;

  return withTransaction(async (client) => {
    const profile = (await getProfileStates([viewer], client)).get(viewer);
    if (!profile) return meetupFailures.noProfile();
    if (!(await activeSportSlugs([t.sport])).has(t.sport)) return meetupFailures.field('sport', 'invalid');
    if (!(await getMunicipality(t.municipalityId))) return meetupFailures.field('municipalityId', 'not_found');
    if (t.routeId && !(await routeExists(client, t.routeId))) return meetupFailures.field('routeId', 'not_found');

    const access = await getGroupAccess(viewer, groupId, client);
    if (!access || !access.visible) return meetupFailures.field('groupId', 'not_found');
    if (access.myStatus !== 'active' || !isGroupManager(access.myRole)) {
      return meetupFailures.forbidden('group_manager_required', { groupId: access.id, groupSlug: access.slug });
    }
    const group = await getGroupContext(client, groupId);
    if (!group) return meetupFailures.field('groupId', 'not_found');
    if (!group.sports.includes(t.sport)) return meetupFailures.field('sport', 'not_in_group');
    const visibility = resolveVisibility(t.visibility, group);
    if (typeof visibility !== 'string') return visibility;
    const capacity = resolveCapacity(t.maxParticipants, group);
    if (typeof capacity !== 'number') return capacity;

    const inserted = await client.query<{ id: string }>(
      `/* series:insert */ INSERT INTO meetup_series (
         group_id, created_by, sport, discipline, route_id, title, description, municipality_id,
         meeting_point_name, meeting_latitude, meeting_longitude, distance_km, elevation_gain_m,
         estimated_minutes, level, pace_min_sec_per_km, pace_max_sec_per_km, attributes, max_participants,
         visibility, instagram_url, facebook_url, strava_url,
         frequency, interval_weeks, weekdays, local_time, timezone, starts_on, ends_on, horizon_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20,
               $21, $22, $23, $24, $25, $26::smallint[], $27::time, $28, $29::date, $30::date, $31)
       RETURNING id`,
      [
        groupId,
        viewer,
        t.sport,
        t.discipline,
        t.routeId,
        t.title,
        t.description,
        t.municipalityId,
        t.meetingPointName,
        t.meetingLatitude,
        t.meetingLongitude,
        t.distanceKm,
        t.elevationGainM,
        t.estimatedMinutes,
        t.level,
        t.paceMinSecPerKm,
        t.paceMaxSecPerKm,
        JSON.stringify(t.attributes),
        capacity,
        visibility,
        t.instagramUrl,
        t.facebookUrl,
        t.stravaUrl,
        r.frequency,
        r.intervalWeeks,
        r.weekdays,
        r.localTime,
        r.timezone,
        r.startsOn,
        r.endsOn,
        r.horizonDays,
      ]
    );
    const id = inserted.rows[0].id;
    const row = await loadSeries(client, id, viewer, { forUpdate: true });
    const created = row ? await generateLocked(client, row, now) : [];
    return { ok: true, id, created: created.length };
  });
}

// ── Future occurrences ───────────────────────────────────────────────────────────

interface OccurrenceRow {
  id: string;
  slug: string;
  title: string;
  created_by: string | null;
  series_occurrence_date: string;
  starts_at: Date;
  municipality_id: string;
  meeting_point_name: string | null;
  meeting_latitude: string | number | null;
  meeting_longitude: string | number | null;
  max_participants: number | null;
}

interface Occupancy {
  others: number;
  signedUp: number;
  guests: number;
  comments: number;
}

/**
 * Locks the future, still scheduled, non-detached occurrences (optionally only after
 * `afterDate`) and then counts who is in them. Two statements on purpose: the counts must be
 * read after the locks are granted, or an RSVP committed while we waited would be missed.
 */
async function lockFutureOccurrences(
  db: Queryable,
  seriesId: string,
  now: Date,
  afterDate: string | null = null
): Promise<{ row: OccurrenceRow; occupancy: Occupancy }[]> {
  const locked = await db.query<OccurrenceRow>(
    `/* series:future-lock */ SELECT id, slug, title, created_by, series_occurrence_date, starts_at, municipality_id,
            meeting_point_name, meeting_latitude, meeting_longitude, max_participants
     FROM meetups
     WHERE series_id = $1 AND NOT series_detached AND status = 'scheduled' AND starts_at > $2::timestamptz
       AND ($3::date IS NULL OR series_occurrence_date > $3::date)
     ORDER BY starts_at, id
     FOR UPDATE`,
    [seriesId, now.toISOString(), afterDate]
  );
  if (locked.rows.length === 0) return [];
  const counts = await db.query<{ id: string; others: string; signed_up: string; guests: string; comments: string }>(
    `/* series:occupancy */ SELECT m.id,
            (SELECT COUNT(*) FROM meetup_participants p
              WHERE p.meetup_id = m.id AND (m.created_by IS NULL OR p.user_id <> m.created_by)) AS others,
            (SELECT COUNT(*) FROM meetup_participants p WHERE p.meetup_id = m.id AND p.status = 'signed_up') AS signed_up,
            (SELECT COUNT(*) FROM meetup_guests mg WHERE mg.meetup_id = m.id) AS guests,
            (SELECT COUNT(*) FROM meetup_comments mc WHERE mc.meetup_id = m.id) AS comments
     FROM meetups m WHERE m.id = ANY($1::uuid[])`,
    [locked.rows.map((r) => r.id)]
  );
  const byId = new Map(counts.rows.map((c) => [c.id, c]));
  return locked.rows.map((row) => {
    const c = byId.get(row.id);
    return {
      row,
      occupancy: {
        others: Number(c?.others ?? 0),
        signedUp: Number(c?.signed_up ?? 0),
        guests: Number(c?.guests ?? 0),
        comments: Number(c?.comments ?? 0),
      },
    };
  });
}

/** Nobody but the organiser, no guests and no comments: safe to delete and regenerate. */
const isEmpty = (o: Occupancy) => o.others === 0 && o.guests === 0 && o.comments === 0;

const occurrenceRef = (row: OccurrenceRow, title: string, startsAt: string): MeetupRef => ({
  id: row.id,
  slug: row.slug,
  title,
  startsAt,
  organizerId: row.created_by,
});

export interface SeriesNotice {
  meetup: MeetupRef;
  userIds: string[];
  data: Record<string, unknown>;
}

async function deleteOccurrences(db: Queryable, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query('/* series:delete-occurrences */ DELETE FROM meetups WHERE id = ANY($1::uuid[])', [ids]);
}

/** Cancels occupied occurrences the series no longer has; returns who to tell (after commit). */
async function cancelOccurrences(
  db: Queryable,
  seriesId: string,
  items: OccurrenceRow[],
  viewer: string,
  reason: SeriesCancelReason
): Promise<SeriesNotice[]> {
  if (items.length === 0) return [];
  await db.query(
    `/* series:cancel-occurrences */ UPDATE meetups
        SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = $2, cancellation_reason = $3
      WHERE id = ANY($1::uuid[]) AND status = 'scheduled'`,
    [items.map((r) => r.id), viewer, reason]
  );
  await postMeetupSystemMessage(
    db,
    items.map((r) => r.id),
    'meetup_cancelled',
    { reasonCode: reason }
  );
  const notices: SeriesNotice[] = [];
  for (const row of items) {
    notices.push({
      meetup: occurrenceRef(row, row.title, new Date(row.starts_at).toISOString()),
      userIds: await participantIds(db, row.id, viewer),
      data: { reason, reasonCode: reason, seriesId },
    });
  }
  return notices;
}

// ── Update (scope = future) ──────────────────────────────────────────────────────

export interface SeriesWriteNotices {
  updated: SeriesNotice[];
  cancelled: SeriesNotice[];
  promoted: { meetup: MeetupRef; userIds: string[] }[];
}

export type UpdateSeriesResult =
  | MeetupFailure
  | { ok: true; applied: MeetupSeriesApplied; notices: SeriesWriteNotices };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The stored template as parseSeriesTemplate input. */
const templateInput = (row: SeriesRow): Record<string, unknown> => ({
  sport: row.sport,
  discipline: row.discipline,
  routeId: row.route_id,
  title: row.title,
  description: row.description,
  municipalityId: row.municipality_id,
  meetingPointName: row.meeting_point_name,
  meetingLatitude: num(row.meeting_latitude),
  meetingLongitude: num(row.meeting_longitude),
  distanceKm: num(row.distance_km),
  elevationGainM: row.elevation_gain_m,
  estimatedMinutes: row.estimated_minutes,
  level: row.level,
  paceMinSecPerKm: row.pace_min_sec_per_km,
  paceMaxSecPerKm: row.pace_max_sec_per_km,
  attributes: row.attributes,
  maxParticipants: row.max_participants,
  visibility: row.visibility,
  instagramUrl: row.instagram_url,
  facebookUrl: row.facebook_url,
  stravaUrl: row.strava_url,
});

const recurrenceInput = (row: SeriesRow): Record<string, unknown> => ({
  ...toRule(row),
  horizonDays: row.horizon_days,
});

function changesFor(before: OccurrenceRow, after: SeriesRow, startsAt: string): MeetupChange[] {
  const changes: MeetupChange[] = [];
  if (new Date(before.starts_at).getTime() !== Date.parse(startsAt)) changes.push('startsAt');
  if (before.municipality_id !== after.municipality_id) changes.push('municipality');
  if (
    (before.meeting_point_name ?? null) !== (after.meeting_point_name ?? null) ||
    num(before.meeting_latitude) !== num(after.meeting_latitude) ||
    num(before.meeting_longitude) !== num(after.meeting_longitude)
  ) {
    changes.push('meetingPoint');
  }
  return changes;
}

/**
 * PATCH { scope: 'future', template?, recurrence? } — managers only. The stored template /
 * rule merged with the body is validated as a whole; when `template.routeId` changes, the
 * route fills the distance / elevation / time left empty (`prefillFromRoute`). Sport and group are immutable. Then, for
 * every future (not started), scheduled, non-detached occurrence:
 * - empty (only the organiser, no guests, no comments) → deleted and regenerated from the new
 *   template / rule;
 * - occupied and its date left the rule → cancelled (`series_changed`) and its people notified;
 * - occupied otherwise → template copied in place; the time follows the new rule (never into
 *   the past); the cap is never lowered below the seats taken (raising it promotes the queue);
 *   date / town / meeting point changes notify `meetup_updated`.
 * Detached ("only this one") and cancelled occurrences are left alone.
 */
export async function updateSeries(
  viewer: string,
  seriesId: string,
  body: Record<string, unknown>,
  now: Date = new Date()
): Promise<UpdateSeriesResult> {
  if (body.scope === undefined || body.scope === null || body.scope === '') return meetupFailures.field('scope', 'required');
  if (body.scope !== 'future') return meetupFailures.field('scope', 'invalid');
  if (body.template !== undefined && !isPlainObject(body.template)) return meetupFailures.field('template', 'invalid');
  if (body.recurrence !== undefined && !isPlainObject(body.recurrence)) return meetupFailures.field('recurrence', 'invalid');
  const tBody = (body.template ?? {}) as Record<string, unknown>;
  const rBody = (body.recurrence ?? {}) as Record<string, unknown>;

  return withTransaction(async (client) => {
    await lockSeries(client, seriesId);
    const row = await loadSeries(client, seriesId, viewer, { forUpdate: true });
    if (!row) return meetupFailures.missing('series_not_found');
    const access = seriesAccess(row);
    if (!access.visible) return meetupFailures.missing('series_not_found');
    if (!access.canManage) return meetupFailures.forbidden('group_manager_required');

    if (tBody.sport !== undefined && tBody.sport !== row.sport) return meetupFailures.field('sport', 'immutable');
    if (body.groupId !== undefined && body.groupId !== row.group_id) return meetupFailures.field('groupId', 'immutable');
    if (tBody.maxParticipants === null) return meetupFailures.field('maxParticipants', 'invalid');

    let mergedTemplate = templateInput(row);
    for (const key of SERIES_TEMPLATE_KEYS) if (tBody[key] !== undefined) mergedTemplate[key] = tBody[key];
    // A new route fills the distance / elevation / time the merged template leaves empty.
    if (tBody.routeId !== undefined && (tBody.routeId || null) !== row.route_id) {
      mergedTemplate = await prefillFromRoute(client, mergedTemplate, row.sport);
    }
    const template = parseSeriesTemplate(mergedTemplate);
    if (!template.ok) return meetupFailures.field(template.field, template.code);
    const t = template.value;

    const mergedRule = recurrenceInput(row);
    for (const key of SERIES_RECURRENCE_KEYS) if (rBody[key] !== undefined) mergedRule[key] = rBody[key];
    const recurrence = parseSeriesRecurrence(mergedRule, {
      now,
      requireFutureStart: rBody.startsOn !== undefined && rBody.startsOn !== row.starts_on,
      requireFutureEnd: rBody.endsOn !== undefined && rBody.endsOn !== row.ends_on,
    });
    if (!recurrence.ok) return meetupFailures.field(recurrence.field, recurrence.code);
    const r = recurrence.value;

    if (t.municipalityId !== row.municipality_id && !(await getMunicipality(t.municipalityId))) {
      return meetupFailures.field('municipalityId', 'not_found');
    }
    if (t.routeId && t.routeId !== row.route_id && !(await routeExists(client, t.routeId))) {
      return meetupFailures.field('routeId', 'not_found');
    }
    const group = await getGroupContext(client, row.group_id);
    if (!group) return meetupFailures.missing('series_not_found');
    const visibility = tBody.visibility === undefined ? row.visibility : resolveVisibility(t.visibility, group);
    if (typeof visibility !== 'string') return visibility;
    const capacity =
      tBody.maxParticipants === undefined ? row.max_participants : resolveCapacity(t.maxParticipants, group);
    if (capacity !== null && typeof capacity !== 'number') return capacity;

    await client.query(
      `/* series:update */ UPDATE meetup_series SET
         discipline = $2, route_id = $3, title = $4, description = $5, municipality_id = $6,
         meeting_point_name = $7, meeting_latitude = $8, meeting_longitude = $9, distance_km = $10,
         elevation_gain_m = $11, estimated_minutes = $12, level = $13, pace_min_sec_per_km = $14,
         pace_max_sec_per_km = $15, attributes = $16::jsonb, max_participants = $17, visibility = $18,
         instagram_url = $19, facebook_url = $20, strava_url = $21,
         frequency = $22, interval_weeks = $23, weekdays = $24::smallint[], local_time = $25::time,
         timezone = $26, starts_on = $27::date, ends_on = $28::date, horizon_days = $29
       WHERE id = $1`,
      [
        seriesId,
        t.discipline,
        t.routeId,
        t.title,
        t.description,
        t.municipalityId,
        t.meetingPointName,
        t.meetingLatitude,
        t.meetingLongitude,
        t.distanceKm,
        t.elevationGainM,
        t.estimatedMinutes,
        t.level,
        t.paceMinSecPerKm,
        t.paceMaxSecPerKm,
        JSON.stringify(t.attributes),
        capacity,
        visibility,
        t.instagramUrl,
        t.facebookUrl,
        t.stravaUrl,
        r.frequency,
        r.intervalWeeks,
        r.weekdays,
        r.localTime,
        r.timezone,
        r.startsOn,
        r.endsOn,
        r.horizonDays,
      ]
    );
    const fresh = await loadSeries(client, seriesId, viewer);
    if (!fresh) return meetupFailures.missing('series_not_found');
    const rule = toRule(fresh);
    const newCap = occurrenceCapacity(fresh);
    const newVisibility = occurrenceVisibility(fresh);

    const applied: MeetupSeriesApplied = { updated: 0, replaced: 0, cancelled: 0, created: 0 };
    const notices: SeriesWriteNotices = { updated: [], cancelled: [], promoted: [] };
    const toDelete: string[] = [];
    const toCancel: OccurrenceRow[] = [];

    for (const { row: occ, occupancy } of await lockFutureOccurrences(client, seriesId, now)) {
      if (isEmpty(occupancy)) {
        toDelete.push(occ.id);
        continue;
      }
      if (!isOccurrenceDate(rule, occ.series_occurrence_date)) {
        toCancel.push(occ);
        continue;
      }
      const moved = occurrenceInstant(rule, occ.series_occurrence_date);
      const startsAt =
        moved && moved.getTime() > now.getTime() ? moved.toISOString() : new Date(occ.starts_at).toISOString();
      const occupied = occupancy.signedUp + occupancy.guests;
      const cap = Math.max(newCap, occupied);
      await client.query(
        `/* series:update-occurrence */ UPDATE meetups m SET
           discipline = s.discipline, route_id = s.route_id, title = s.title, description = s.description,
           municipality_id = s.municipality_id, meeting_point_name = s.meeting_point_name,
           meeting_latitude = s.meeting_latitude, meeting_longitude = s.meeting_longitude,
           distance_km = s.distance_km, elevation_gain_m = s.elevation_gain_m,
           estimated_minutes = s.estimated_minutes, level = s.level,
           pace_min_sec_per_km = s.pace_min_sec_per_km, pace_max_sec_per_km = s.pace_max_sec_per_km,
           attributes = s.attributes, instagram_url = s.instagram_url, facebook_url = s.facebook_url,
           strava_url = s.strava_url, timezone = s.timezone,
           starts_at = $3::timestamptz, max_participants = $4, visibility = $5
         FROM meetup_series s
         WHERE m.id = $1 AND s.id = $2`,
        [occ.id, seriesId, startsAt, cap, newVisibility]
      );
      applied.updated++;
      const ref = occurrenceRef(occ, fresh.title, startsAt);
      const changes = changesFor(occ, fresh, startsAt);
      if (changes.length > 0) {
        notices.updated.push({
          meetup: ref,
          userIds: await participantIds(client, occ.id, viewer),
          data: { changes, seriesId },
        });
      }
      if (occ.max_participants !== null && cap > Number(occ.max_participants)) {
        const promoted = await promoteWaitlist(client, occ.id, cap);
        if (promoted.length > 0) notices.promoted.push({ meetup: ref, userIds: promoted });
      }
    }

    await deleteOccurrences(client, toDelete);
    applied.replaced = toDelete.length;
    notices.cancelled = await cancelOccurrences(client, seriesId, toCancel, viewer, 'series_changed');
    applied.cancelled = toCancel.length;
    applied.created = (await generateLocked(client, fresh, now)).length;
    return { ok: true, applied, notices };
  });
}

// ── Pause / resume / end ─────────────────────────────────────────────────────────

async function lockForManager(client: Queryable, viewer: string, seriesId: string): Promise<SeriesRow | MeetupFailure> {
  await lockSeries(client, seriesId);
  const row = await loadSeries(client, seriesId, viewer, { forUpdate: true });
  if (!row || !seriesAccess(row).visible) return meetupFailures.missing('series_not_found');
  if (!seriesAccess(row).canManage) return meetupFailures.forbidden('group_manager_required');
  return row;
}

const isFailure = (v: unknown): v is MeetupFailure =>
  typeof v === 'object' && v !== null && (v as { ok?: unknown }).ok === false;

export type ToggleSeriesResult = MeetupFailure | { ok: true; isActive: boolean; changed: boolean; created: number };

/** Paused series generate nothing; the occurrences already created stay as they are. */
export async function pauseSeries(viewer: string, seriesId: string): Promise<ToggleSeriesResult> {
  return withTransaction(async (client) => {
    const row = await lockForManager(client, viewer, seriesId);
    if (isFailure(row)) return row;
    if (!row.is_active) return { ok: true, isActive: false, changed: false, created: 0 };
    await client.query('/* series:pause */ UPDATE meetup_series SET is_active = FALSE, paused_at = NOW() WHERE id = $1', [
      seriesId,
    ]);
    return { ok: true, isActive: false, changed: true, created: 0 };
  });
}

/** Resumes a paused series and generates the missing occurrences right away. */
export async function resumeSeries(viewer: string, seriesId: string, now: Date = new Date()): Promise<ToggleSeriesResult> {
  return withTransaction(async (client) => {
    const row = await lockForManager(client, viewer, seriesId);
    if (isFailure(row)) return row;
    const changed = !row.is_active;
    if (changed) {
      await client.query(
        '/* series:resume */ UPDATE meetup_series SET is_active = TRUE, paused_at = NULL WHERE id = $1',
        [seriesId]
      );
    }
    const fresh = changed ? await loadSeries(client, seriesId, viewer) : row;
    const created = fresh ? await generateLocked(client, fresh, now) : [];
    return { ok: true, isActive: true, changed, created: created.length };
  });
}

export type EndSeriesResult =
  | MeetupFailure
  | { ok: true; endsOn: string; deleted: number; cancelled: number; notices: SeriesNotice[] };

/**
 * POST end { endsOn }: last day (inclusive, not before today). Future, scheduled, non-detached
 * occurrences after it are deleted when empty or cancelled (`series_ended`, notified) otherwise.
 */
export async function endSeries(
  viewer: string,
  seriesId: string,
  rawEndsOn: unknown,
  now: Date = new Date()
): Promise<EndSeriesResult> {
  return withTransaction(async (client) => {
    const row = await lockForManager(client, viewer, seriesId);
    if (isFailure(row)) return row;
    const endsOn = parseSeriesEndsOn(rawEndsOn, { now, timezone: row.timezone, startsOn: row.starts_on });
    if (!endsOn.ok) return meetupFailures.field(endsOn.field, endsOn.code);

    await client.query('/* series:end */ UPDATE meetup_series SET ends_on = $2::date WHERE id = $1', [
      seriesId,
      endsOn.value,
    ]);
    const after = await lockFutureOccurrences(client, seriesId, now, endsOn.value);
    const empty = after.filter((o) => isEmpty(o.occupancy)).map((o) => o.row.id);
    const occupied = after.filter((o) => !isEmpty(o.occupancy)).map((o) => o.row);
    await deleteOccurrences(client, empty);
    const notices = await cancelOccurrences(client, seriesId, occupied, viewer, 'series_ended');
    return { ok: true, endsOn: endsOn.value, deleted: empty.length, cancelled: occupied.length, notices };
  });
}

// ── Read ─────────────────────────────────────────────────────────────────────────

const NEXT_OCCURRENCE_JOIN = `LEFT JOIN LATERAL (
       SELECT nm.id, nm.slug, nm.starts_at FROM meetups nm
       WHERE nm.series_id = s.id AND nm.status = 'scheduled' AND nm.starts_at > $3::timestamptz
       ORDER BY nm.starts_at, nm.id LIMIT 1) nx ON TRUE`;

function toSummary(row: SeriesRow): MeetupSeriesSummary {
  return {
    id: row.id,
    group: { id: row.group_id, slug: row.group_slug, name: row.group_name },
    sport: row.sport,
    discipline: row.discipline,
    title: row.title,
    municipality: { id: row.municipality_id, name: row.municipality_name, provinceName: row.province_name },
    level: row.level,
    rule: describeRule(toRule(row)),
    horizonDays: Number(row.horizon_days),
    isActive: row.is_active,
    pausedAt: iso(row.paused_at),
    nextOccurrence:
      row.next_id && row.next_starts_at
        ? { id: row.next_id, slug: row.next_slug ?? '', startsAt: iso(row.next_starts_at) as string }
        : null,
    createdAt: iso(row.created_at) as string,
    updatedAt: iso(row.updated_at) as string,
  };
}

const toTemplateView = (row: SeriesRow): MeetupSeriesTemplateView => ({
  sport: row.sport,
  discipline: row.discipline,
  routeId: row.route_id,
  title: row.title,
  description: row.description,
  municipalityId: row.municipality_id,
  meetingPointName: row.meeting_point_name,
  meetingLatitude: num(row.meeting_latitude),
  meetingLongitude: num(row.meeting_longitude),
  distanceKm: num(row.distance_km),
  elevationGainM: row.elevation_gain_m,
  estimatedMinutes: row.estimated_minutes,
  level: row.level,
  paceMinSecPerKm: row.pace_min_sec_per_km,
  paceMaxSecPerKm: row.pace_max_sec_per_km,
  attributes: row.attributes ?? {},
  maxParticipants: row.max_participants,
  visibility: row.visibility,
  instagramUrl: row.instagram_url,
  facebookUrl: row.facebook_url,
  stravaUrl: row.strava_url,
});

interface OccurrenceItemRow {
  id: string;
  slug: string;
  series_occurrence_date: string;
  starts_at: Date;
  status: MeetupStatus;
  series_detached: boolean;
  max_participants: number | null;
  signed_up_count: string | number;
  waitlisted_count: string | number;
  guests_count: string | number;
}

/** Detail: template, rule, the next occurrences with their counts and the viewer's permissions. */
export async function getSeriesDetail(viewer: string, seriesId: string, now: Date = new Date()): Promise<MeetupSeriesDetail | null> {
  const result = await query<SeriesRow>(
    `/* series:detail */ SELECT ${SERIES_COLUMNS}, nx.id AS next_id, nx.slug AS next_slug, nx.starts_at AS next_starts_at
     FROM meetup_series s
     ${SERIES_JOINS}
     ${NEXT_OCCURRENCE_JOIN}
     WHERE s.id = $1`,
    [seriesId, viewer, now.toISOString()]
  );
  const row = result.rows[0];
  if (!row) return null;
  const access = seriesAccess(row);
  if (!access.visible) return null;

  const [occurrences, organizer] = await Promise.all([
    query<OccurrenceItemRow>(
      `/* series:occurrences */ SELECT m.id, m.slug, m.series_occurrence_date, m.starts_at, m.status, m.series_detached,
              m.max_participants,
              (SELECT COUNT(*) FROM meetup_participants c WHERE c.meetup_id = m.id AND c.status = 'signed_up') AS signed_up_count,
              (SELECT COUNT(*) FROM meetup_participants c WHERE c.meetup_id = m.id AND c.status = 'waitlisted') AS waitlisted_count,
              (SELECT COUNT(*) FROM meetup_guests c WHERE c.meetup_id = m.id) AS guests_count
       FROM meetups m
       WHERE m.series_id = $1 AND m.status IN ('scheduled', 'cancelled') AND m.starts_at > $2::timestamptz
       ORDER BY m.starts_at, m.id
       LIMIT $3`,
      [seriesId, now.toISOString(), SERIES_DETAIL_OCCURRENCES]
    ),
    row.created_by && !row.blocked_with_creator ? getUserSummary(row.created_by) : Promise.resolve(null),
  ]);

  const items: MeetupSeriesOccurrenceItem[] = occurrences.rows.map((o) => ({
    id: o.id,
    slug: o.slug,
    occurrenceDate: o.series_occurrence_date,
    startsAt: iso(o.starts_at) as string,
    status: o.status,
    detached: o.series_detached === true,
    counts: toCounts(Number(o.signed_up_count), Number(o.guests_count), Number(o.waitlisted_count), o.max_participants),
  }));

  return {
    ...toSummary(row),
    template: toTemplateView(row),
    route: row.route_id ? { id: row.route_id, slug: row.route_slug ?? '', title: row.route_title ?? '' } : null,
    organizer,
    occurrences: items,
    permissions: {
      canEdit: access.canManage,
      canPause: access.canManage && row.is_active,
      canResume: access.canManage && !row.is_active,
      canEnd: access.canManage,
    },
  };
}

export type ListSeriesResult = MeetupFailure | { ok: true; page: CursorPage<MeetupSeriesSummary> };

/**
 * Series of a group, newest first (keyset on created_at, id). Active members only (404
 * group_not_found when the group is not visible, 403 group_membership_required otherwise);
 * managers also see paused series.
 */
export async function listSeries(
  viewer: string,
  groupId: string,
  { limit, cursor }: CursorParams,
  now: Date = new Date()
): Promise<ListSeriesResult> {
  const access = await getGroupAccess(viewer, groupId);
  if (!access || !access.visible) return meetupFailures.missing('group_not_found');
  if (access.myStatus !== 'active') {
    return meetupFailures.forbidden('group_membership_required', { groupId: access.id, groupSlug: access.slug });
  }
  const manager = isGroupManager(access.myRole);
  const result = await query<SeriesRow>(
    `/* series:list */ SELECT ${SERIES_COLUMNS}, nx.id AS next_id, nx.slug AS next_slug, nx.starts_at AS next_starts_at,
            ${cursorTimestampSql('s.created_at')} AS cursor_k
     FROM meetup_series s
     ${SERIES_JOINS}
     ${NEXT_OCCURRENCE_JOIN}
     WHERE s.group_id = $1 AND ($4::boolean OR s.is_active)
       AND ($5::timestamptz IS NULL OR (s.created_at, s.id) < ($5::timestamptz, $6::uuid))
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT $7`,
    [groupId, viewer, now.toISOString(), manager, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return {
    ok: true,
    page: toCursorPage(result.rows, limit, toSummary, (r) => ({ k: r.cursor_k as string, id: r.id })),
  };
}
