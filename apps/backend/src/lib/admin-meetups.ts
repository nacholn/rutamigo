import type {
  AdminMeetup,
  AdminMeetupDetail,
  AdminMeetupWhen,
  MeetupStatus,
  PaginatedData,
  SportSlug,
} from '@rutamigo/config';
import { containsPattern } from './admin-users';
import { query, withTransaction } from './db';
import { meetupFailures, type MeetupFailure } from './meetup-errors';
import { meetupRef, participantIds, type MeetupRef } from './meetup-participation';
import {
  detailExtras,
  getMeetupAccess,
  MEETUP_DETAIL_COLUMNS,
  MEETUP_JOIN,
  MEETUP_SUMMARY_COLUMNS,
  toPublicMeetupSummary,
  type DetailRow,
  type MeetupSummaryRow,
} from './meetups';
import { iso } from './users';

/**
 * Meetups in the admin panel: every meetup (private ones and those of inactive groups too),
 * edit / cancel / reactivate through meetup-lifecycle.ts with `asAdmin`, and hard delete.
 * SQL statements carry a leading `/* admin-meetup:<name> *\/` tag so tests can recognise them.
 */

interface AdminExtraRow {
  created_at: Date;
  total?: string | number;
}

type AdminMeetupRow = MeetupSummaryRow & AdminExtraRow;

const toAdminMeetup = (row: AdminMeetupRow): AdminMeetup => ({
  ...toPublicMeetupSummary(row),
  createdBy: row.created_by && row.organizer_name !== null ? { userId: row.created_by, name: row.organizer_name } : null,
  groupInactive: row.group_id !== null && row.group_active === false,
  createdAt: iso(row.created_at) as string,
});

const WHEN_SQL: Record<AdminMeetupWhen, { where: string; order: string }> = {
  upcoming: { where: 'm.starts_at >= NOW()', order: 'm.starts_at ASC, m.id ASC' },
  past: { where: 'm.starts_at < NOW()', order: 'm.starts_at DESC, m.id DESC' },
  all: { where: 'TRUE', order: 'm.starts_at DESC, m.id DESC' },
};

export interface AdminMeetupFilters {
  search: string;
  sport: SportSlug | null;
  status: MeetupStatus | null;
  when: AdminMeetupWhen;
  limit: number;
  offset: number;
}

/** `search` matches title, slug or group name (literal, case-insensitive). */
export async function listAdminMeetups({
  search,
  sport,
  status,
  when,
  limit,
  offset,
}: AdminMeetupFilters): Promise<PaginatedData<AdminMeetup>> {
  const window = WHEN_SQL[when];
  const result = await query<AdminMeetupRow>(
    `/* admin-meetup:list */ SELECT ${MEETUP_SUMMARY_COLUMNS}, m.created_at, COUNT(*) OVER () AS total
     FROM meetups m
     ${MEETUP_JOIN}
     WHERE ($1::text IS NULL OR m.title ILIKE $1 OR m.slug ILIKE $1 OR g.name ILIKE $1)
       AND ($2::text IS NULL OR m.sport = $2)
       AND ($3::text IS NULL OR m.status = $3)
       AND ${window.where}
     ORDER BY ${window.order}
     LIMIT $4 OFFSET $5`,
    [search ? containsPattern(search) : null, sport, status, limit, offset]
  );
  return {
    items: result.rows.map(toAdminMeetup),
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    limit,
    offset,
  };
}

export async function getAdminMeetup(id: string): Promise<AdminMeetupDetail | null> {
  const result = await query<DetailRow>(
    `/* admin-meetup:detail */ SELECT ${MEETUP_DETAIL_COLUMNS}
     FROM meetups m
     ${MEETUP_JOIN}
     LEFT JOIN routes r ON r.id = m.route_id AND r.deleted_at IS NULL
     WHERE m.id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...toAdminMeetup(row),
    ...detailExtras(row),
    maxParticipants: row.max_participants,
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
    updatedAt: iso(row.updated_at) as string,
  };
}

export type AdminMeetupDeleteResult =
  | MeetupFailure
  | { ok: true; id: string; meetup: MeetupRef; notify: string[]; imagePathBases: string[] };

/**
 * Hard delete: sign-ups, guests, comments, photos and the chat go with it (ON DELETE CASCADE).
 * Returns who to tell (only for a scheduled meetup still ahead) and the photo files to remove
 * once the transaction commits.
 */
export async function deleteAdminMeetup(adminId: string, id: string, now: Date = new Date()): Promise<AdminMeetupDeleteResult> {
  return withTransaction(async (db): Promise<AdminMeetupDeleteResult> => {
    const access = await getMeetupAccess(adminId, id, db, { forUpdate: true });
    if (!access) return meetupFailures.notFound();
    const upcoming = access.status === 'scheduled' && access.startsAt.getTime() > now.getTime();
    const notify = upcoming ? await participantIds(db, id, adminId) : [];
    const images = await db.query<{ image_path_base: string }>(
      '/* admin-meetup:images */ SELECT image_path_base FROM meetup_images WHERE meetup_id = $1',
      [id]
    );
    await db.query('/* admin-meetup:delete */ DELETE FROM meetups WHERE id = $1', [id]);
    return {
      ok: true,
      id,
      meetup: meetupRef(access),
      notify,
      imagePathBases: images.rows.map((r) => r.image_path_base),
    };
  });
}
