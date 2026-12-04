import {
  DEMO_IMPORT_LIMITS,
  MEETUP_AUTO_CLOSE_DEFAULT_MINUTES,
  MEETUP_AUTO_CLOSE_GRACE_MINUTES,
  MEETUP_PAYLOAD_KEYS,
  isDemoGroupSlug,
  isDemoMeetupSlug,
  normalizeDemoEmail,
  parseMeetupPayload,
  type DemoImportItemResult,
  type DemoImportResult,
  type MeetupPayload,
} from '@rutamigo/config';
import { isUniqueViolation } from './article-api';
import { syncMeetupChatMembers } from './chat-membership';
import { query, withTransaction, type Queryable } from './db';
import {
  activeUserIdsByEmail,
  checkEnvelope,
  groupIdsBySlug,
  invalidRow,
  isPlainObject,
  isReportRow,
  unknownKey,
  type Checked,
} from './import-common';
import type { MeetupFailure } from './meetup-errors';
import { createMeetupInTx } from './meetup-lifecycle';

/**
 * Import of meetups from a JSON file (POST /api/webadmin/meetups/import, seed data). Each item
 * is the create form (parseMeetupPayload) plus a fixed slug (the key), the organiser's email,
 * its group slug, its route (creator email + title) and the emails signed up. The meetup is
 * created with the same checks as the app (createMeetupInTx); past dates are allowed, and a
 * meetup that is already over is closed like the auto-close worker does, with everyone signed
 * up as `completed`. No notifications.
 */

const PAYLOAD_FIELDS = MEETUP_PAYLOAD_KEYS.filter((k) => k !== 'groupId' && k !== 'routeId');
const ITEM_FIELDS: readonly string[] = [...PAYLOAD_FIELDS, 'slug', 'creatorEmail', 'group', 'route', 'participants'];

export interface PreparedMeetup {
  index: number;
  key: string;
  title: string;
  payload: MeetupPayload;
  creatorEmail: string;
  group: string | null;
  route: { creatorEmail: string; title: string } | null;
  participants: string[];
}

export type MeetupBundleCheck = { ok: true; items: Checked<PreparedMeetup>[] } | { ok: false; error: string; field: string };

function parseRouteRef(raw: unknown): { creatorEmail: string; title: string } | null | false {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw) || unknownKey(raw, ['creatorEmail', 'title'])) return false;
  const creatorEmail = normalizeDemoEmail(raw.creatorEmail);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  return creatorEmail && title ? { creatorEmail, title } : false;
}

/** Validates the file and every item (no database access). */
export function checkMeetupBundle(body: Record<string, unknown>, now: Date = new Date()): MeetupBundleCheck {
  const envelope = checkEnvelope(body);
  if (!envelope.ok) return envelope;
  const seen = new Set<string>();
  const items = envelope.items.map((raw, index): Checked<PreparedMeetup> => {
    const item = isPlainObject(raw) ? raw : {};
    const key = typeof item.slug === 'string' ? item.slug : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const bad = (field: string) => invalidRow(index, key, title, field);
    if (!isPlainObject(raw)) return bad('item');
    const extra = unknownKey(item, ITEM_FIELDS);
    if (extra) return bad(extra);
    if (!isDemoMeetupSlug(item.slug) || seen.has(item.slug)) return bad('slug');
    seen.add(item.slug);

    const fields = Object.fromEntries(PAYLOAD_FIELDS.filter((f) => item[f] !== undefined).map((f) => [f, item[f]]));
    const parsed = parseMeetupPayload(fields, { now, requireFuture: false });
    if (!parsed.ok) return bad(parsed.field);
    const creatorEmail = normalizeDemoEmail(item.creatorEmail);
    if (!creatorEmail) return bad('creatorEmail');
    if (item.group !== undefined && item.group !== null && !isDemoGroupSlug(item.group)) return bad('group');
    const route = parseRouteRef(item.route);
    if (route === false) return bad('route');

    const rawParticipants = item.participants ?? [];
    if (!Array.isArray(rawParticipants) || rawParticipants.length > DEMO_IMPORT_LIMITS.maxParticipants) {
      return bad('participants');
    }
    const participants: string[] = [];
    for (const [i, value] of rawParticipants.entries()) {
      const email = normalizeDemoEmail(value);
      if (!email || email === creatorEmail || participants.includes(email)) return bad(`participants.${i}`);
      participants.push(email);
    }
    return {
      index,
      key: item.slug,
      title: parsed.value.title,
      payload: parsed.value,
      creatorEmail,
      group: typeof item.group === 'string' ? item.group : null,
      route,
      participants,
    };
  });
  return { ok: true, items };
}

async function meetupSlugTaken(slug: string): Promise<boolean> {
  const result = await query('/* import:meetup-exists */ SELECT 1 FROM meetups WHERE slug = $1', [slug]);
  return (result.rowCount ?? 0) > 0;
}

async function routeIdOf(creatorId: string, title: string): Promise<string | null> {
  const result = await query<{ id: string }>(
    `/* import:meetup-route */ SELECT id FROM routes
     WHERE created_by = $1 AND title = $2 AND is_published AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1`,
    [creatorId, title]
  );
  return result.rows[0]?.id ?? null;
}

/** The report row of a createMeetupInTx failure. */
function failureRow(row: Omit<DemoImportItemResult, 'status'>, failure: MeetupFailure): DemoImportItemResult {
  const { field, reason } = failure.details as { field?: unknown; reason?: unknown };
  if (typeof field === 'string') return { ...row, status: 'failed', reason: 'invalid', field };
  if (reason === 'group_membership_required' || reason === 'no_profile') {
    return { ...row, status: 'failed', reason: 'ref', field: 'creatorEmail' };
  }
  return { ...row, status: 'failed', reason: 'error' };
}

class RowFailure extends Error {
  constructor(readonly row: DemoImportItemResult) {
    super('import row failed');
  }
}

/** Signs the participants up in file order: past the cap they are waitlisted. */
async function signUp(db: Queryable, meetupId: string, userIds: string[]): Promise<void> {
  const meetup = (
    await db.query<{ max_participants: number }>('/* import:meetup-cap */ SELECT max_participants FROM meetups WHERE id = $1', [
      meetupId,
    ])
  ).rows[0];
  let seats = 1; // the organiser
  for (const userId of userIds) {
    const waitlisted = seats >= Number(meetup.max_participants);
    if (!waitlisted) seats++;
    await db.query(
      `/* import:meetup-participant */ INSERT INTO meetup_participants (meetup_id, user_id, status, waitlisted_at)
       VALUES ($1, $2, $3::text, CASE WHEN $3::text = 'waitlisted' THEN NOW() END) ON CONFLICT (meetup_id, user_id) DO NOTHING`,
      [meetupId, userId, waitlisted ? 'waitlisted' : 'signed_up']
    );
  }
  if (userIds.length) await syncMeetupChatMembers(db, [meetupId], userIds);
}

/**
 * A meetup already over (start + duration + grace, like the auto-close worker) becomes finished,
 * dated as if it had been planned a week ahead, and whoever was signed up attended it.
 */
async function closeIfOver(db: Queryable, meetupId: string, now: Date): Promise<void> {
  const closed = await db.query(
    `/* import:meetup-close */ UPDATE meetups
        SET status = 'finished',
            started_at = starts_at,
            finished_at = LEAST(starts_at + make_interval(mins => COALESCE(estimated_minutes, $2::int)), $1::timestamptz),
            auto_closed_at = $1::timestamptz,
            created_at = LEAST(created_at, starts_at - INTERVAL '7 days')
      WHERE id = $4
        AND starts_at + make_interval(mins => COALESCE(estimated_minutes, $2::int) + $3::int) <= $1::timestamptz`,
    [now.toISOString(), MEETUP_AUTO_CLOSE_DEFAULT_MINUTES, MEETUP_AUTO_CLOSE_GRACE_MINUTES, meetupId]
  );
  if ((closed.rowCount ?? 0) === 0) return;
  await db.query(
    `/* import:meetup-attended */ UPDATE meetup_participants mp
        SET attendance_status = 'completed', attendance_updated_at = $2::timestamptz,
            joined_at = LEAST(mp.joined_at, m.starts_at - INTERVAL '2 days')
       FROM meetups m
      WHERE m.id = mp.meetup_id AND mp.meetup_id = $1 AND mp.status = 'signed_up'`,
    [meetupId, now.toISOString()]
  );
}

/** Active members of `groupId` among `userIds`. */
async function activeMembers(db: Queryable, groupId: string, userIds: string[]): Promise<Set<string>> {
  const result = await db.query<{ user_id: string }>(
    `/* import:meetup-group-members */ SELECT user_id FROM group_members
     WHERE group_id = $1 AND user_id = ANY($2::uuid[]) AND status = 'active'`,
    [groupId, userIds]
  );
  return new Set(result.rows.map((r) => r.user_id));
}

async function createImportedMeetup(
  item: PreparedMeetup,
  row: Omit<DemoImportItemResult, 'status'>,
  ids: { creator: string; groupId: string | null; routeId: string | null; participants: string[] },
  now: Date
): Promise<string> {
  return withTransaction(async (db) => {
    const payload: MeetupPayload = { ...item.payload, groupId: ids.groupId, routeId: ids.routeId };
    const created = await createMeetupInTx(db, ids.creator, payload, { slug: item.key });
    if (!created.ok) throw new RowFailure(failureRow(row, created));
    const visibility = (
      await db.query<{ visibility: string }>('/* import:meetup-visibility */ SELECT visibility FROM meetups WHERE id = $1', [
        created.id,
      ])
    ).rows[0]?.visibility;
    if (visibility === 'private' && ids.groupId && ids.participants.length) {
      const members = await activeMembers(db, ids.groupId, ids.participants);
      const outsider = ids.participants.findIndex((id) => !members.has(id));
      if (outsider !== -1) throw new RowFailure({ ...row, status: 'failed', reason: 'ref', field: `participants.${outsider}` });
    }
    await signUp(db, created.id, ids.participants);
    await closeIfOver(db, created.id, now);
    return created.id;
  });
}

/** Runs a checked bundle, one meetup after another, each in its own transaction. */
export async function importMeetupBundle(
  check: Extract<MeetupBundleCheck, { ok: true }>,
  options: { dryRun: boolean; now?: Date }
): Promise<DemoImportResult> {
  const now = options.now ?? new Date();
  const prepared = check.items.filter((i): i is PreparedMeetup => !isReportRow(i));
  const emails = prepared.flatMap((i) => [i.creatorEmail, ...i.participants, ...(i.route ? [i.route.creatorEmail] : [])]);
  const people = await activeUserIdsByEmail([...new Set(emails)]);
  const groups = await groupIdsBySlug([...new Set(prepared.flatMap((i) => (i.group ? [i.group] : [])))]);
  const results: DemoImportItemResult[] = [];

  for (const item of check.items) {
    if (isReportRow(item)) {
      results.push(item);
      continue;
    }
    const row = { index: item.index, key: item.key, title: item.title };
    const refFail = (field: string) => results.push({ ...row, status: 'failed', reason: 'ref', field });
    try {
      if (await meetupSlugTaken(item.key)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      const creator = people.get(item.creatorEmail);
      if (!creator) {
        refFail('creatorEmail');
        continue;
      }
      const missing = item.participants.findIndex((email) => !people.has(email));
      if (missing !== -1) {
        refFail(`participants.${missing}`);
        continue;
      }
      const groupId = item.group ? groups.get(item.group) : null;
      if (groupId === undefined) {
        refFail('group');
        continue;
      }
      let routeId: string | null = null;
      if (item.route) {
        const routeCreator = people.get(item.route.creatorEmail);
        routeId = routeCreator ? await routeIdOf(routeCreator, item.route.title) : null;
        if (!routeId) {
          refFail('route');
          continue;
        }
      }
      if (options.dryRun) {
        results.push({ ...row, status: 'valid' });
        continue;
      }
      const participants = item.participants.map((email) => people.get(email)!);
      const id = await createImportedMeetup(item, row, { creator, groupId, routeId, participants }, now);
      results.push({ ...row, status: 'created', id });
    } catch (error) {
      if (error instanceof RowFailure) {
        results.push(error.row);
        continue;
      }
      if (isUniqueViolation(error)) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      console.error('[MeetupImport] item error:', error);
      results.push({ ...row, status: 'failed', reason: 'error' });
    }
  }
  return { dryRun: options.dryRun, items: results };
}
