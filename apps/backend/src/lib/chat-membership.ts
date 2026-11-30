import type { DbEvent, SystemMessageCode } from '@rutamigo/config';
import type { Queryable } from './db';
import { membershipEvent, messageEvent, publishDbEvents } from './chat-events';

/**
 * Keeps conversation_members in step with the source of truth (group_members, meetups,
 * meetup_participants). Every function runs INSIDE the caller's transaction, right after the
 * membership change, and RECONCILES instead of applying a delta: it reads who should be in and
 * adds / removes accordingly, so calling it twice (or for someone whose state did not change) is
 * harmless.
 *
 * Rules (docs/features/FEATURE_CHAT.md):
 * - group chat: active members of the group. Joining / leaving posts a `member_joined` /
 *   `member_left` system message (group chats only; meetup chats stay quiet).
 * - meetup chat: organiser + participants (signed up AND waitlisted) + active owner / admins of
 *   the meetup's group. A newly promoted group manager joins the chats of the group's scheduled
 *   and in-progress meetups; a demoted one leaves every chat of the group's meetups where they
 *   are neither organiser nor participant.
 * - DMs are never synced here: both people stay members; whether they may write is decided at
 *   read time (friends, no block, active accounts).
 *
 * Leaving keeps the row (`left_at`), so rejoining restores it; the watermark is moved to the
 * current last message (no backlog of "unread" from while they were away). Removals publish
 * `{ kind: 'membership', scope: 'conversation', action: 'removed' }` so apps/realtime takes the
 * user's sockets out of the room; additions publish `added` (informative).
 */

export interface MembershipChange {
  conversationId: string;
  userId: string;
  action: 'added' | 'removed';
}

type ChangeRow = { conversation_id: string; user_id: string; action: 'added' | 'removed' };

const toChanges = (rows: ChangeRow[]): MembershipChange[] =>
  rows.map((r) => ({ conversationId: r.conversation_id, userId: r.user_id, action: r.action }));

const unique = (ids: Iterable<string | null | undefined>) => [...new Set([...ids].filter((id): id is string => !!id))];

/** Rejoin: clear left_at, restart the watermark at the current last message. */
const REJOIN = `ON CONFLICT (conversation_id, user_id) DO UPDATE
    SET left_at = NULL, joined_at = NOW(), last_read_message_id = EXCLUDED.last_read_message_id, last_read_at = NULL
    WHERE cm.left_at IS NOT NULL`;

// ── Creation ───────────────────────────────────────────────────────────────────────────

/** The group's conversation (idempotent). */
export async function ensureGroupConversation(db: Queryable, groupId: string): Promise<void> {
  await db.query(
    `/* chat:ensure-group */ INSERT INTO conversations (kind, group_id) VALUES ('group', $1)
     ON CONFLICT (group_id) DO NOTHING`,
    [groupId]
  );
}

/** The meetups' conversations (idempotent, one statement). */
export async function ensureMeetupConversations(db: Queryable, meetupIds: string[]): Promise<void> {
  if (meetupIds.length === 0) return;
  await db.query(
    `/* chat:ensure-meetups */ INSERT INTO conversations (kind, meetup_id)
     SELECT 'meetup', id FROM unnest($1::uuid[]) AS u(id)
     ON CONFLICT (meetup_id) DO NOTHING`,
    [meetupIds]
  );
}

// ── System messages ────────────────────────────────────────────────────────────────────

export interface SystemMessageInput {
  conversationId: string;
  code: SystemMessageCode;
  subjectId?: string | null;
  data?: Record<string, unknown>;
}

/**
 * Inserts system messages (in order) and bumps each conversation's last message. The caller
 * must hold the conversation rows' lock (FOR UPDATE) so ids stay in commit order. Returns the
 * `message new` events to publish.
 */
async function insertSystemMessages(db: Queryable, items: SystemMessageInput[]): Promise<DbEvent[]> {
  if (items.length === 0) return [];
  const result = await db.query<{ id: string; conversation_id: string }>(
    `/* chat:system-messages */ WITH ins AS (
       INSERT INTO messages (conversation_id, kind, system_code, subject_id, data)
       SELECT u.c, 'system', u.code, u.subject, u.data
       FROM unnest($1::uuid[], $2::text[], $3::uuid[], $4::jsonb[]) WITH ORDINALITY AS u(c, code, subject, data, ord)
       ORDER BY u.ord
       RETURNING id, conversation_id, created_at
     ), bump AS (
       UPDATE conversations c SET last_message_id = x.id, last_message_at = x.created_at
       FROM (SELECT DISTINCT ON (conversation_id) conversation_id, id, created_at
             FROM ins ORDER BY conversation_id, id DESC) x
       WHERE c.id = x.conversation_id AND (c.last_message_id IS NULL OR c.last_message_id < x.id)
     )
     SELECT id::text AS id, conversation_id FROM ins ORDER BY id`,
    [
      items.map((i) => i.conversationId),
      items.map((i) => i.code),
      items.map((i) => i.subjectId ?? null),
      items.map((i) => JSON.stringify(i.data ?? {})),
    ]
  );
  return result.rows.map((r) => messageEvent(r.conversation_id, r.id, 'new'));
}

/**
 * A system message in each meetup's chat (meetup_cancelled / meetup_reactivated), locking the
 * conversations first. Meetups without a conversation are skipped.
 */
export async function postMeetupSystemMessage(
  db: Queryable,
  meetupIds: string[],
  code: Extract<SystemMessageCode, 'meetup_cancelled' | 'meetup_reactivated'>,
  data: Record<string, unknown> = {}
): Promise<void> {
  if (meetupIds.length === 0) return;
  const convs = await db.query<{ id: string }>(
    `/* chat:lock-meetup-conversations */ SELECT id FROM conversations
     WHERE meetup_id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [meetupIds]
  );
  const events = await insertSystemMessages(
    db,
    convs.rows.map((c) => ({ conversationId: c.id, code, data }))
  );
  await publishDbEvents(db, events);
}

const membershipEvents = (changes: MembershipChange[]): DbEvent[] =>
  changes.map((c) => membershipEvent(c.userId, c.conversationId, c.action));

// ── Groups ─────────────────────────────────────────────────────────────────────────────

/** Group chat: add the active members among `userIds`, remove the rest (locks the conversation). */
const SYNC_GROUP_SQL = `/* chat:sync-group */ WITH conv AS (
  SELECT id, last_message_id FROM conversations WHERE group_id = $1 FOR UPDATE
), wanted AS (
  SELECT u.user_id, EXISTS (
    SELECT 1 FROM group_members gm WHERE gm.group_id = $1 AND gm.user_id = u.user_id AND gm.status = 'active'
  ) AS active
  FROM unnest($2::uuid[]) AS u(user_id)
), added AS (
  INSERT INTO conversation_members AS cm (conversation_id, user_id, last_read_message_id)
  SELECT conv.id, w.user_id, conv.last_message_id FROM conv JOIN wanted w ON w.active
  ${REJOIN}
  RETURNING cm.conversation_id, cm.user_id
), removed AS (
  UPDATE conversation_members cm SET left_at = NOW()
  FROM conv, wanted w
  WHERE cm.conversation_id = conv.id AND cm.user_id = w.user_id AND NOT w.active AND cm.left_at IS NULL
  RETURNING cm.conversation_id, cm.user_id
)
SELECT conversation_id, user_id, 'added' AS action FROM added
UNION ALL
SELECT conversation_id, user_id, 'removed' AS action FROM removed`;

/**
 * Meetup chats of the group's meetups for (ex-)managers: active owner / admins join the
 * scheduled and in-progress ones; anyone else leaves those where they are neither organiser
 * nor participant.
 */
const SYNC_GROUP_MEETUPS_SQL = `/* chat:sync-group-meetups */ WITH wanted AS (
  SELECT u.user_id, EXISTS (
    SELECT 1 FROM group_members gm
    WHERE gm.group_id = $1 AND gm.user_id = u.user_id AND gm.status = 'active' AND gm.role IN ('owner', 'admin')
  ) AS manager
  FROM unnest($2::uuid[]) AS u(user_id)
), convs AS (
  SELECT c.id, c.last_message_id, mt.id AS meetup_id, mt.created_by, mt.status
  FROM conversations c JOIN meetups mt ON mt.id = c.meetup_id
  WHERE mt.group_id = $1
), added AS (
  INSERT INTO conversation_members AS cm (conversation_id, user_id, last_read_message_id)
  SELECT convs.id, w.user_id, convs.last_message_id
  FROM convs JOIN wanted w ON w.manager
  WHERE convs.status IN ('scheduled', 'in_progress')
  ${REJOIN}
  RETURNING cm.conversation_id, cm.user_id
), removed AS (
  UPDATE conversation_members cm SET left_at = NOW()
  FROM convs, wanted w
  WHERE cm.conversation_id = convs.id AND cm.user_id = w.user_id AND NOT w.manager AND cm.left_at IS NULL
    AND convs.created_by IS DISTINCT FROM w.user_id
    AND NOT EXISTS (SELECT 1 FROM meetup_participants mp WHERE mp.meetup_id = convs.meetup_id AND mp.user_id = w.user_id)
  RETURNING cm.conversation_id, cm.user_id
)
SELECT conversation_id, user_id, 'added' AS action FROM added
UNION ALL
SELECT conversation_id, user_id, 'removed' AS action FROM removed`;

/**
 * After any change of `userIds`' membership or role in the group (join, approve, accept an
 * invitation, leave, remove, promote, demote, transfer, panel role change, group creation).
 * Call it in the same transaction, with the group row already locked.
 */
export async function syncGroupChatMembers(
  db: Queryable,
  groupId: string,
  userIds: Iterable<string | null | undefined>
): Promise<MembershipChange[]> {
  const ids = unique(userIds);
  if (ids.length === 0) return [];
  await ensureGroupConversation(db, groupId);
  const group = toChanges((await db.query<ChangeRow>(SYNC_GROUP_SQL, [groupId, ids])).rows);
  const meetups = toChanges((await db.query<ChangeRow>(SYNC_GROUP_MEETUPS_SQL, [groupId, ids])).rows);

  const system = await insertSystemMessages(
    db,
    group.map((c) => ({
      conversationId: c.conversationId,
      code: c.action === 'added' ? 'member_joined' : 'member_left',
      subjectId: c.userId,
    }))
  );
  const changes = [...group, ...meetups];
  await publishDbEvents(db, [...membershipEvents(changes), ...system]);
  return changes;
}

// ── Meetups ────────────────────────────────────────────────────────────────────────────

/**
 * Meetup chats: organiser + participants (any status) + active group owner / admins. `userIds`
 * null = everyone of those meetups (creation); otherwise only those people are added / removed.
 */
const SYNC_MEETUPS_SQL = `/* chat:sync-meetups */ WITH conv AS (
  SELECT c.id, c.meetup_id, c.last_message_id FROM conversations c WHERE c.meetup_id = ANY($1::uuid[])
), desired AS (
  SELECT conv.id AS conversation_id, u.user_id, conv.last_message_id
  FROM conv
  JOIN meetups mt ON mt.id = conv.meetup_id
  CROSS JOIN LATERAL (
    SELECT mt.created_by AS user_id WHERE mt.created_by IS NOT NULL
    UNION
    SELECT mp.user_id FROM meetup_participants mp WHERE mp.meetup_id = mt.id
    UNION
    SELECT gm.user_id FROM group_members gm
    WHERE gm.group_id = mt.group_id AND gm.status = 'active' AND gm.role IN ('owner', 'admin')
  ) u
  WHERE $2::uuid[] IS NULL OR u.user_id = ANY($2::uuid[])
), added AS (
  INSERT INTO conversation_members AS cm (conversation_id, user_id, last_read_message_id)
  SELECT conversation_id, user_id, last_message_id FROM desired
  ${REJOIN}
  RETURNING cm.conversation_id, cm.user_id
), removed AS (
  UPDATE conversation_members cm SET left_at = NOW()
  FROM conv
  WHERE cm.conversation_id = conv.id AND cm.left_at IS NULL
    AND ($2::uuid[] IS NULL OR cm.user_id = ANY($2::uuid[]))
    AND NOT EXISTS (SELECT 1 FROM desired d WHERE d.conversation_id = cm.conversation_id AND d.user_id = cm.user_id)
  RETURNING cm.conversation_id, cm.user_id
)
SELECT conversation_id, user_id, 'added' AS action FROM added
UNION ALL
SELECT conversation_id, user_id, 'removed' AS action FROM removed`;

/**
 * After creating meetups (normal or series occurrences: `userIds` omitted → everyone) or an
 * RSVP join / leave (`userIds` = that person). Same transaction as the change.
 */
export async function syncMeetupChatMembers(
  db: Queryable,
  meetupIds: string[],
  userIds: Iterable<string> | null = null,
  { create = false }: { create?: boolean } = {}
): Promise<MembershipChange[]> {
  if (meetupIds.length === 0) return [];
  const ids = userIds === null ? null : unique(userIds);
  if (ids !== null && ids.length === 0) return [];
  if (create) await ensureMeetupConversations(db, meetupIds);
  const changes = toChanges((await db.query<ChangeRow>(SYNC_MEETUPS_SQL, [meetupIds, ids])).rows);
  await publishDbEvents(db, membershipEvents(changes));
  return changes;
}
