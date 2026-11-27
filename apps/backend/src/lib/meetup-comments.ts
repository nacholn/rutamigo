import type { CursorPage, MeetupComment } from '@rutamigo/config';
import { query } from './db';
import { blockedEitherWaySql, isBlockedEitherWay } from './blocks';
import { meetupFailures, type MeetupFailure } from './meetup-errors';
import { meetupRef, type MeetupRef } from './meetup-participation';
import { canComment, getMeetupAccess, type MeetupAccess } from './meetups';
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
 * Meetup comments: oldest first with keyset pagination on (created_at, id), never showing
 * anyone blocked either way with the viewer (nor inactive accounts). Anyone who sees the
 * meetup reads them; the organiser, participants (also waitlisted) and active group members
 * write. A reply must point at a comment of the same meetup. The author, the organiser and
 * group owner / admins delete.
 */

interface CommentRow extends UserSummaryRow {
  id: string;
  content: string;
  reply_to_id: string | null;
  is_edited: boolean;
  created_at: Date;
  updated_at: Date;
  cursor_k: string;
}

const toComment = (row: CommentRow, viewer: string, access: MeetupAccess): MeetupComment => ({
  id: row.id,
  content: row.content,
  replyToId: row.reply_to_id,
  isEdited: row.is_edited,
  createdAt: iso(row.created_at) as string,
  updatedAt: iso(row.updated_at) as string,
  author: toUserSummary(row),
  canDelete: row.user_id === viewer || access.canManage,
});

export type ListCommentsResult = MeetupFailure | { ok: true; page: CursorPage<MeetupComment> };

export async function listMeetupComments(
  viewer: string,
  meetupId: string,
  { limit, cursor }: CursorParams
): Promise<ListCommentsResult> {
  const access = await getMeetupAccess(viewer, meetupId);
  if (!access || !access.visible) return meetupFailures.notFound();
  const result = await query<CommentRow>(
    `/* meetup:comments */ SELECT c.id, c.content, c.reply_to_id, c.is_edited, c.created_at, c.updated_at,
            ${cursorTimestampSql('c.created_at')} AS cursor_k, ${USER_SUMMARY_COLUMNS}
     FROM meetup_comments c
     JOIN profiles p ON p.user_id = c.user_id AND p.is_active
     ${USER_SUMMARY_JOIN}
     WHERE c.meetup_id = $2
       AND ${blockedEitherWaySql('$1', 'c.user_id')}
       AND ($3::timestamptz IS NULL OR (c.created_at, c.id) > ($3::timestamptz, $4::uuid))
     ORDER BY c.created_at, c.id
     LIMIT $5`,
    [viewer, meetupId, cursor?.k ?? null, cursor?.id ?? null, limit + 1]
  );
  return {
    ok: true,
    page: toCursorPage(
      result.rows,
      limit,
      (row) => toComment(row, viewer, access),
      (row) => ({ k: row.cursor_k, id: row.id })
    ),
  };
}

export type AddCommentResult =
  | MeetupFailure
  | { ok: true; comment: MeetupComment; meetup: MeetupRef; notify: string[]; replyToAuthor: string | null };

/**
 * Adds a comment. Notifies the organiser and, for a reply, the replied-to author (never the
 * author, never anyone blocked either way with them). A reply to a comment of another meetup, a
 * missing one or one by someone blocked → 400 { field: 'replyToId', code: 'not_found' }.
 */
export async function addMeetupComment(
  viewer: string,
  meetupId: string,
  content: string,
  replyToId: string | null
): Promise<AddCommentResult> {
  const access = await getMeetupAccess(viewer, meetupId);
  if (!access || !access.visible) return meetupFailures.notFound();
  if (!canComment(access)) return meetupFailures.forbidden('not_participant');

  let replyToAuthor: string | null = null;
  if (replyToId) {
    const target = await query<{ user_id: string }>(
      '/* meetup:comment-target */ SELECT user_id FROM meetup_comments WHERE id = $1 AND meetup_id = $2',
      [replyToId, meetupId]
    );
    const author = target.rows[0]?.user_id;
    if (!author || (author !== viewer && (await isBlockedEitherWay(viewer, author)))) {
      return meetupFailures.field('replyToId', 'not_found');
    }
    replyToAuthor = author;
  }

  const inserted = await query<{ id: string; is_edited: boolean; created_at: Date; updated_at: Date }>(
    `/* meetup:add-comment */ INSERT INTO meetup_comments (meetup_id, user_id, content, reply_to_id)
     VALUES ($1, $2, $3, $4) RETURNING id, is_edited, created_at, updated_at`,
    [meetupId, viewer, content, replyToId]
  );
  const row = inserted.rows[0];
  const author = await getUserSummary(viewer);
  if (!author) return meetupFailures.noProfile();

  const notify: string[] = [];
  for (const candidate of [access.createdBy, replyToAuthor]) {
    if (!candidate || candidate === viewer || notify.includes(candidate)) continue;
    if (await isBlockedEitherWay(viewer, candidate)) continue;
    notify.push(candidate);
  }
  return {
    ok: true,
    comment: {
      id: row.id,
      content,
      replyToId,
      isEdited: row.is_edited,
      createdAt: iso(row.created_at) as string,
      updatedAt: iso(row.updated_at) as string,
      author,
      canDelete: true,
    },
    meetup: meetupRef(access),
    notify,
    replyToAuthor,
  };
}

export type DeleteCommentResult = MeetupFailure | { ok: true; id: string; deleted: true };

/** Hard delete (replies keep living, their reply_to_id becomes NULL). Its notifications go too. */
export async function deleteMeetupComment(viewer: string, meetupId: string, commentId: string): Promise<DeleteCommentResult> {
  const access = await getMeetupAccess(viewer, meetupId);
  if (!access || !access.visible) return meetupFailures.notFound();
  const target = await query<{ user_id: string }>(
    '/* meetup:comment-target */ SELECT user_id FROM meetup_comments WHERE id = $1 AND meetup_id = $2',
    [commentId, meetupId]
  );
  const author = target.rows[0]?.user_id;
  if (!author) return meetupFailures.missing('comment_not_found');
  if (author !== viewer && !access.canManage) return meetupFailures.forbidden('not_allowed');

  await query('/* meetup:delete-comment */ DELETE FROM meetup_comments WHERE id = $1 AND meetup_id = $2', [
    commentId,
    meetupId,
  ]);
  await query(
    `/* meetup:delete-comment-notifications */ DELETE FROM notifications
     WHERE type = 'meetup_comment' AND related_type = 'meetup' AND related_id = $1 AND data->>'commentId' = $2`,
    [meetupId, commentId]
  );
  return { ok: true, id: commentId, deleted: true };
}
