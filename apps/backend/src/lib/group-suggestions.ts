import {
  MAX_PENDING_GROUP_SUGGESTIONS,
  type AdminGroupSuggestion,
  type CursorPage,
  type GroupSuggestion,
  type GroupSuggestionPayload,
  type GroupSuggestionStatus,
  type GroupType,
  type PaginatedData,
  type SportSlug,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { createGroupInTx, type NewGroup } from './admin-groups';
import { cursorTimestampSql, toCursorPage, type CursorParams } from './pagination';
import { getProfileStates, iso } from './users';

/**
 * Group suggestions: people propose groups, platform admins approve (creating the group with
 * its owner in one transaction) or reject them. At most MAX_PENDING_GROUP_SUGGESTIONS pending
 * per person; the check and the insert run under a per-user advisory lock.
 */

const SUGGESTION_COLUMNS = `s.id, s.user_id, s.name, s.description, s.sports, s.type, s.status,
       s.admin_note, s.reviewed_by, s.reviewed_at, s.created_at,
       ${cursorTimestampSql('s.created_at')} AS cursor_k,
       s.municipality_id, sm.name AS municipality_name, sm.province_name,
       cg.id AS created_group_id, cg.slug AS created_group_slug,
       u.name AS user_name, u.email AS user_email`;
const SUGGESTION_FROM = `FROM group_suggestions s
     LEFT JOIN municipalities sm ON sm.id = s.municipality_id
     LEFT JOIN groups cg ON cg.id = s.created_group_id
     LEFT JOIN profiles u ON u.user_id = s.user_id`;
const SUGGESTION_SELECT = `SELECT ${SUGGESTION_COLUMNS} ${SUGGESTION_FROM}`;

interface SuggestionRow {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  sports: SportSlug[];
  type: GroupType;
  status: GroupSuggestionStatus;
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  cursor_k: string;
  municipality_id: string | null;
  municipality_name: string | null;
  province_name: string | null;
  created_group_id: string | null;
  created_group_slug: string | null;
  user_name: string | null;
  user_email: string | null;
  total?: string;
}

export const toGroupSuggestion = (row: SuggestionRow): GroupSuggestion => ({
  id: row.id,
  name: row.name,
  description: row.description,
  sports: row.sports,
  type: row.type,
  municipality: row.municipality_id
    ? { id: row.municipality_id, name: row.municipality_name ?? '', provinceName: row.province_name ?? '' }
    : null,
  status: row.status,
  adminNote: row.admin_note,
  createdGroup:
    row.created_group_id && row.created_group_slug ? { id: row.created_group_id, slug: row.created_group_slug } : null,
  reviewedAt: iso(row.reviewed_at),
  createdAt: iso(row.created_at) as string,
});

export const toAdminGroupSuggestion = (row: SuggestionRow): AdminGroupSuggestion => ({
  ...toGroupSuggestion(row),
  user: row.user_name !== null ? { userId: row.user_id, name: row.user_name, email: row.user_email ?? '' } : null,
  reviewedBy: row.reviewed_by,
});

async function getRow(id: string, db: Queryable = { query }): Promise<SuggestionRow | null> {
  const result = await db.query<SuggestionRow>(`${SUGGESTION_SELECT} WHERE s.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function getAdminGroupSuggestion(id: string): Promise<AdminGroupSuggestion | null> {
  const row = await getRow(id);
  return row ? toAdminGroupSuggestion(row) : null;
}

// ── People ─────────────────────────────────────────────────────────────────────

export type CreateSuggestionOutcome =
  | { kind: 'no_profile' }
  | { kind: 'too_many_pending' }
  | { kind: 'created'; suggestion: GroupSuggestion };

/** The caller has validated the payload and that the municipality exists. */
export async function createGroupSuggestion(
  viewer: string,
  payload: GroupSuggestionPayload
): Promise<CreateSuggestionOutcome> {
  const id = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`group-suggestions:${viewer}`]);
    if (!(await getProfileStates([viewer], client)).has(viewer)) return 'no_profile' as const;
    const pending = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM group_suggestions WHERE user_id = $1 AND status = 'pending'`,
      [viewer]
    );
    if (Number(pending.rows[0]?.count ?? 0) >= MAX_PENDING_GROUP_SUGGESTIONS) return 'too_many_pending' as const;
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO group_suggestions (user_id, name, description, sports, type, municipality_id)
       VALUES ($1, $2, $3, $4::text[], $5, $6) RETURNING id`,
      [viewer, payload.name, payload.description, payload.sports, payload.type, payload.municipalityId]
    );
    return inserted.rows[0].id;
  });
  if (id === 'no_profile' || id === 'too_many_pending') return { kind: id };
  const row = await getRow(id);
  return { kind: 'created', suggestion: toGroupSuggestion(row as SuggestionRow) };
}

/** My suggestions, newest first. */
export async function listMySuggestions(
  viewer: string,
  { limit, cursor }: CursorParams
): Promise<CursorPage<GroupSuggestion>> {
  const result = await query<SuggestionRow>(
    `${SUGGESTION_SELECT}
     WHERE s.user_id = $1
       AND ($2::timestamptz IS NULL OR (s.created_at, s.id) < ($2::timestamptz, $3::uuid))
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT $4`,
    [viewer, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return toCursorPage(result.rows, limit, toGroupSuggestion, (row) => ({ k: row.cursor_k, id: row.id }));
}

// ── Admin ──────────────────────────────────────────────────────────────────────

/** Panel list: pending first (oldest first, FIFO review), then the reviewed ones (newest first). */
export async function listAdminSuggestions({
  status,
  limit,
  offset,
}: {
  status: GroupSuggestionStatus | null;
  limit: number;
  offset: number;
}): Promise<PaginatedData<AdminGroupSuggestion>> {
  const result = await query<SuggestionRow>(
    `SELECT ${SUGGESTION_COLUMNS}, COUNT(*) OVER () AS total ${SUGGESTION_FROM}
     WHERE ($1::text IS NULL OR s.status = $1)
     ORDER BY (s.status = 'pending') DESC,
              CASE WHEN s.status = 'pending' THEN s.created_at END ASC,
              s.created_at DESC, s.id
     LIMIT $2 OFFSET $3`,
    [status, limit, offset]
  );
  return {
    items: result.rows.map(toAdminGroupSuggestion),
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    limit,
    offset,
  };
}

/** The suggestion as a group payload (defaults for the approval form / merge). */
export async function getSuggestionForReview(
  id: string
): Promise<{ status: GroupSuggestionStatus; userId: string; defaults: Record<string, unknown> } | null> {
  const row = await getRow(id);
  if (!row) return null;
  return {
    status: row.status,
    userId: row.user_id,
    defaults: {
      name: row.name,
      description: row.description,
      type: row.type,
      municipalityId: row.municipality_id,
      sports: row.sports,
    },
  };
}

export type ReviewOutcome =
  | { kind: 'not_found' }
  | { kind: 'not_pending'; status: GroupSuggestionStatus }
  | { kind: 'owner_unavailable' }
  | { kind: 'approved'; suggestion: AdminGroupSuggestion; group: { id: string; slug: string; name: string }; suggester: string }
  | { kind: 'rejected'; suggestion: AdminGroupSuggestion; suggester: string };

/**
 * Approves: in ONE transaction creates the group, its sports and the owner membership
 * (`ownerUserId`, an active profile) and marks the suggestion approved with the new group.
 */
export async function approveSuggestion(
  admin: string,
  id: string,
  group: NewGroup,
  ownerUserId: string
): Promise<ReviewOutcome> {
  const outcome = await withTransaction(async (client) => {
    const locked = await client.query<{ status: GroupSuggestionStatus; user_id: string }>(
      'SELECT status, user_id FROM group_suggestions WHERE id = $1 FOR UPDATE',
      [id]
    );
    const s = locked.rows[0];
    if (!s) return { kind: 'not_found' } as const;
    if (s.status !== 'pending') return { kind: 'not_pending', status: s.status } as const;
    const owner = (await getProfileStates([ownerUserId], client)).get(ownerUserId);
    if (!owner?.isActive) return { kind: 'owner_unavailable' } as const;

    const created = await createGroupInTx(client, group, ownerUserId, admin);
    await client.query(
      `UPDATE group_suggestions SET status = 'approved', created_group_id = $2, reviewed_by = $3,
         reviewed_at = NOW() WHERE id = $1`,
      [id, created.id, admin]
    );
    return { kind: 'created', group: { ...created, name: group.name }, suggester: s.user_id } as const;
  });
  if (outcome.kind !== 'created') return outcome;
  const row = await getRow(id);
  return {
    kind: 'approved',
    suggestion: toAdminGroupSuggestion(row as SuggestionRow),
    group: outcome.group,
    suggester: outcome.suggester,
  };
}

/** Rejects a pending suggestion with an optional note for the person. */
export async function rejectSuggestion(admin: string, id: string, note: string | null): Promise<ReviewOutcome> {
  const result = await query<{ user_id: string }>(
    `UPDATE group_suggestions SET status = 'rejected', admin_note = $2, reviewed_by = $3, reviewed_at = NOW()
     WHERE id = $1 AND status = 'pending' RETURNING user_id`,
    [id, note, admin]
  );
  const row = await getRow(id);
  if (!row) return { kind: 'not_found' };
  if (!result.rows[0]) return { kind: 'not_pending', status: row.status };
  return { kind: 'rejected', suggestion: toAdminGroupSuggestion(row), suggester: result.rows[0].user_id };
}
