import {
  ACCOUNT_PURGE_AFTER_DAYS,
  DELETED_USER_NAME,
  ORGANIZER_DELETED_CANCELLATION_REASON,
  deletedUserEmail,
} from '@rutamigo/config';
import { postMeetupSystemMessage, syncGroupChatMembers, syncMeetupChatMembers } from './chat-membership';
import { withTransaction, type Queryable } from './db';
import { refreshMemberCount } from './groups';
import { deleteLocalImagesQuietly } from './local-images';
import { notifyMeetup, notifyPromoted } from './meetup-notify';
import { participantIds, promoteWaitlist, type MeetupRef } from './meetup-participation';
import { iso } from './users';

/**
 * DELETE /api/private/me (docs/features/FEATURE_PRIVACY.md). One transaction, with the profile
 * row locked, that:
 *
 * 1. cancels the upcoming meetups the person organises (same effect as POST …/cancel: status,
 *    reason = ORGANIZER_DELETED_CANCELLATION_REASON, chat system message, participants notified
 *    after the commit) and pauses their active meetup series;
 * 2. gives up their seats in upcoming meetups (with the guests they brought), promoting the
 *    waitlist and leaving those chats;
 * 3. leaves every group (member counts and group chats reconciled; a group they owned keeps
 *    going without owner until a platform admin assigns one) and drops pending invitations;
 * 4. deletes friendships, friend requests (both ways, with their notifications), push
 *    subscriptions, their inbox and push queue, and the photos of their chat messages;
 * 5. anonymises the profile: deleted_at = now, is_active = false, name = DELETED_USER_NAME,
 *    email = deleted+<id>@rutamigo.invalid, no bio / avatar / birth date / sex / town / sports /
 *    notification preferences, most private settings, out of the rankings.
 *
 * Kept until the worker purges the account (ACCOUNT_PURGE_AFTER_DAYS later): the Supabase auth
 * user (withAuth answers 403 account_deleted), chat message texts, meetup comments, past
 * attendance and the routes / meetups they created (authored by "Deleted user").
 */

export type DeleteAccountResult =
  | { kind: 'no_profile' }
  | { kind: 'already_deleted' }
  | { kind: 'deleted'; deletedAt: string; purgeAfter: string };

interface Followups {
  cancelled: { meetup: MeetupRef; notify: string[] }[];
  promoted: { meetup: MeetupRef; userIds: string[] }[];
  images: string[];
}

interface MeetupLockRow {
  id: string;
  slug: string;
  title: string;
  starts_at: Date;
  created_by: string | null;
  max_participants: number | null;
}

const toRef = (row: MeetupLockRow): MeetupRef => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  startsAt: iso(row.starts_at) as string,
  organizerId: row.created_by,
});

async function cancelOrganisedMeetups(client: Queryable, userId: string, out: Followups): Promise<void> {
  const meetups = await client.query<MeetupLockRow>(
    `/* account:organised-meetups */ SELECT id, slug, title, starts_at, created_by, max_participants
     FROM meetups
     WHERE created_by = $1 AND status = 'scheduled' AND starts_at > NOW()
     ORDER BY id
     FOR UPDATE`,
    [userId]
  );
  if (meetups.rows.length === 0) return;
  const ids = meetups.rows.map((m) => m.id);
  await client.query(
    `/* account:cancel-meetups */ UPDATE meetups
        SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = $2, cancellation_reason = $3
      WHERE id = ANY($1::uuid[])`,
    [ids, userId, ORGANIZER_DELETED_CANCELLATION_REASON]
  );
  await postMeetupSystemMessage(client, ids, 'meetup_cancelled', {
    reason: ORGANIZER_DELETED_CANCELLATION_REASON,
    reasonCode: ORGANIZER_DELETED_CANCELLATION_REASON,
  });
  for (const row of meetups.rows) {
    out.cancelled.push({ meetup: toRef(row), notify: await participantIds(client, row.id, userId) });
  }
}

async function leaveUpcomingMeetups(client: Queryable, userId: string, out: Followups): Promise<void> {
  const meetups = await client.query<MeetupLockRow>(
    `/* account:attended-meetups */ SELECT m.id, m.slug, m.title, m.starts_at, m.created_by, m.max_participants
     FROM meetup_participants mp
     JOIN meetups m ON m.id = mp.meetup_id
     WHERE mp.user_id = $1 AND m.status = 'scheduled' AND m.starts_at > NOW()
     ORDER BY m.id
     FOR UPDATE OF m`,
    [userId]
  );
  if (meetups.rows.length === 0) return;
  const ids = meetups.rows.map((m) => m.id);
  await client.query(
    '/* account:leave-meetups */ DELETE FROM meetup_participants WHERE user_id = $1 AND meetup_id = ANY($2::uuid[])',
    [userId, ids]
  );
  await client.query(
    '/* account:leave-guests */ DELETE FROM meetup_guests WHERE added_by = $1 AND meetup_id = ANY($2::uuid[])',
    [userId, ids]
  );
  await syncMeetupChatMembers(client, ids, [userId]);
  for (const row of meetups.rows) {
    const promoted = await promoteWaitlist(client, row.id, row.max_participants);
    if (promoted.length) out.promoted.push({ meetup: toRef(row), userIds: promoted });
  }
}

async function leaveGroups(client: Queryable, userId: string): Promise<void> {
  const groups = await client.query<{ id: string }>(
    `/* account:lock-groups */ SELECT g.id FROM groups g
     WHERE g.id IN (SELECT group_id FROM group_members WHERE user_id = $1)
     ORDER BY g.id
     FOR UPDATE OF g`,
    [userId]
  );
  await client.query('/* account:leave-groups */ DELETE FROM group_members WHERE user_id = $1', [userId]);
  for (const { id } of groups.rows) {
    await refreshMemberCount(client, id);
    await syncGroupChatMembers(client, id, [userId]);
  }
  await client.query(
    `/* account:invitations */ DELETE FROM group_invitations WHERE invitee_id = $1 AND status = 'pending'`,
    [userId]
  );
}

async function clearSocialAndDevices(client: Queryable, userId: string): Promise<void> {
  await client.query(
    `/* account:notifications-about */ DELETE FROM notifications
     WHERE type IN ('friend_request', 'friend_accepted') AND actor_id = $1`,
    [userId]
  );
  await client.query('/* account:friendships */ DELETE FROM friendships WHERE user_id = $1 OR friend_id = $1', [userId]);
  await client.query(
    '/* account:friend-requests */ DELETE FROM friend_requests WHERE requester_id = $1 OR addressee_id = $1',
    [userId]
  );
  await client.query('/* account:push-subscriptions */ DELETE FROM push_subscriptions WHERE user_id = $1', [userId]);
  await client.query('/* account:push-outbox */ DELETE FROM push_outbox WHERE user_id = $1', [userId]);
  await client.query('/* account:inbox */ DELETE FROM notifications WHERE user_id = $1', [userId]);
}

/** Photos of their chat messages: the file goes, the text (if any) stays until the purge. */
async function removeChatImages(client: Queryable, userId: string, out: Followups): Promise<void> {
  const images = await client.query<{ image_path_base: string }>(
    `/* account:chat-images */ SELECT image_path_base FROM messages
     WHERE sender_id = $1 AND image_path_base IS NOT NULL`,
    [userId]
  );
  if (images.rows.length === 0) return;
  await client.query(
    `/* account:clear-chat-images */ UPDATE messages
        SET image_path_base = NULL,
            deleted_at = CASE WHEN body IS NULL THEN NOW() ELSE deleted_at END
      WHERE sender_id = $1 AND image_path_base IS NOT NULL`,
    [userId]
  );
  out.images.push(...images.rows.map((r) => r.image_path_base));
}

/** Runs the deletion; notifications and file removal happen after the commit (best effort). */
export async function deleteAccount(userId: string): Promise<DeleteAccountResult> {
  const out: Followups = { cancelled: [], promoted: [], images: [] };

  const result = await withTransaction(async (client): Promise<DeleteAccountResult> => {
    const locked = await client.query<{ avatar_path_base: string | null; deleted_at: Date | null }>(
      '/* account:lock */ SELECT avatar_path_base, deleted_at FROM profiles WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const profile = locked.rows[0];
    if (!profile) return { kind: 'no_profile' };
    if (profile.deleted_at) return { kind: 'already_deleted' };

    await cancelOrganisedMeetups(client, userId, out);
    await client.query(
      '/* account:pause-series */ UPDATE meetup_series SET is_active = FALSE, paused_at = NOW() WHERE created_by = $1 AND is_active',
      [userId]
    );
    await leaveUpcomingMeetups(client, userId, out);
    await leaveGroups(client, userId);
    await clearSocialAndDevices(client, userId);
    await removeChatImages(client, userId, out);
    await client.query('/* account:sports */ DELETE FROM profile_sports WHERE user_id = $1', [userId]);

    const updated = await client.query<{ deleted_at: Date; purge_after: Date }>(
      `/* account:anonymise */ UPDATE profiles
          SET deleted_at = NOW(), is_active = FALSE,
              name = $2, email = $3, bio = NULL, avatar_path_base = NULL, date_of_birth = NULL,
              sex = NULL, municipality_id = NULL, notification_preferences = '{}'::jsonb,
              profile_visibility = 'friends', show_in_people = FALSE,
              activity_visibility = 'private', friend_requests_from = 'nobody',
              exclude_from_ranking = TRUE
        WHERE user_id = $1
        RETURNING deleted_at, deleted_at + make_interval(days => $4::int) AS purge_after`,
      [userId, DELETED_USER_NAME, deletedUserEmail(userId), ACCOUNT_PURGE_AFTER_DAYS]
    );
    if (profile.avatar_path_base) out.images.push(profile.avatar_path_base);
    const row = updated.rows[0];
    return { kind: 'deleted', deletedAt: iso(row.deleted_at) as string, purgeAfter: iso(row.purge_after) as string };
  });

  if (result.kind === 'deleted') await runFollowups(out);
  return result;
}

async function runFollowups(out: Followups): Promise<void> {
  try {
    for (const { meetup, notify } of out.cancelled) {
      await notifyMeetup(notify, 'meetup_cancelled', meetup, {
        data: { reason: ORGANIZER_DELETED_CANCELLATION_REASON, reasonCode: ORGANIZER_DELETED_CANCELLATION_REASON },
      });
    }
    for (const { meetup, userIds } of out.promoted) await notifyPromoted(userIds, meetup);
  } catch (error) {
    console.error('[AccountDeletion] notify error:', error);
  }
  await deleteLocalImagesQuietly(out.images);
}
