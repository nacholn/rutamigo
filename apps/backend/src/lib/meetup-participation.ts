import {
  MEETUP_MAX_GUESTS_PER_PARTICIPANT,
  isMeetupFull,
  type MeetupCounts,
  type MeetupGuest,
  type ParticipantStatus,
} from '@rutamigo/config';
import { syncMeetupChatMembers } from './chat-membership';
import { withTransaction, type Queryable } from './db';
import { isBlockedEitherWay } from './blocks';
import { meetupFailures, type MeetupFailure } from './meetup-errors';
import {
  countSeats,
  getMeetupAccess,
  getWaitlistPosition,
  isOpenForSignUp,
  mayJoin,
  seatCountsToApi,
  toGuest,
  type MeetupAccess,
} from './meetups';
import { getProfileStates } from './users';

/**
 * Seats: RSVP (join / leave), guests and the waitlist. Every write runs in one transaction that
 * first locks the meetup row (`getMeetupAccess(..., { forUpdate: true })`), so two people racing
 * for the last seat are serialised and the waitlist is promoted consistently.
 *
 * Capacity = signed-up participants + guests (waitlisted people do not count). When a seat frees
 * up (someone leaves, a guest is removed, the cap is raised) the oldest waitlisted people are
 * promoted in the same transaction; the caller notifies them after the commit.
 */

export interface MeetupRef {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  organizerId: string | null;
}

export const meetupRef = (a: MeetupAccess): MeetupRef => ({
  id: a.id,
  slug: a.slug,
  title: a.title,
  startsAt: a.startsAt.toISOString(),
  organizerId: a.createdBy,
});

/**
 * Promotes as many waitlisted people (oldest first) as there are free seats. Call it while the
 * meetup row is locked and only for scheduled meetups. Returns the promoted user ids.
 */
export async function promoteWaitlist(db: Queryable, meetupId: string, capacity: number | null): Promise<string[]> {
  const seats = await countSeats(db, meetupId);
  if (seats.waitlisted === 0) return [];
  const free = capacity === null ? seats.waitlisted : Math.max(0, capacity - seats.signedUp - seats.guests);
  if (free === 0) return [];
  const promoted = await db.query<{ user_id: string }>(
    `/* meetup:promote */ WITH next AS (
       SELECT user_id FROM meetup_participants
       WHERE meetup_id = $1 AND status = 'waitlisted'
       ORDER BY waitlisted_at, user_id
       LIMIT $2)
     UPDATE meetup_participants mp
        SET status = 'signed_up', waitlisted_at = NULL
       FROM next
      WHERE mp.meetup_id = $1 AND mp.user_id = next.user_id
     RETURNING mp.user_id`,
    [meetupId, free]
  );
  return promoted.rows.map((r) => r.user_id);
}

/** Participants to tell about a change (signed up and waitlisted), except `except`. */
export async function participantIds(db: Queryable, meetupId: string, except: string | null): Promise<string[]> {
  const result = await db.query<{ user_id: string }>(
    `/* meetup:participant-ids */ SELECT user_id FROM meetup_participants
     WHERE meetup_id = $1 AND ($2::uuid IS NULL OR user_id <> $2::uuid)`,
    [meetupId, except]
  );
  return result.rows.map((r) => r.user_id);
}

// ── Join ─────────────────────────────────────────────────────────────────────────

export type JoinResult =
  | MeetupFailure
  | {
      ok: true;
      status: ParticipantStatus;
      waitlistPosition: number | null;
      changed: boolean;
      counts: MeetupCounts;
      meetup: MeetupRef;
      /** Organiser to notify (not when it is me, not blocked either way); null otherwise. */
      notifyOrganizer: string | null;
      /** People promoted while self-healing the queue (seat free but people waiting). */
      promoted: string[];
    };

/**
 * PUT rsvp: take a seat, or a place in the queue when full. Idempotent: someone already in
 * gets their current status back (`changed: false`). `private` meetups need an active group
 * membership. Cancelled → 409 meetup_cancelled; started / finished / already past → 409
 * meetup_closed.
 */
export async function joinMeetup(viewer: string, meetupId: string, now: Date = new Date()): Promise<JoinResult> {
  return withTransaction(async (client) => {
    const profile = (await getProfileStates([viewer], client)).get(viewer);
    if (!profile) return meetupFailures.noProfile();

    const access = await getMeetupAccess(viewer, meetupId, client, { forUpdate: true });
    if (!access || !access.visible) return meetupFailures.notFound();
    const meetup = meetupRef(access);

    if (access.myStatus) {
      const counts = seatCountsToApi(await countSeats(client, meetupId), access.maxParticipants);
      const position =
        access.myStatus === 'waitlisted' ? await getWaitlistPosition(client, meetupId, viewer) : null;
      return {
        ok: true,
        status: access.myStatus,
        waitlistPosition: position,
        changed: false,
        counts,
        meetup,
        notifyOrganizer: null,
        promoted: [],
      };
    }

    if (access.status === 'cancelled') return meetupFailures.conflict('meetup_cancelled');
    if (!isOpenForSignUp(access, now)) return meetupFailures.conflict('meetup_closed', { status: access.status });
    if (!mayJoin(access)) {
      return meetupFailures.forbidden('group_membership_required', {
        groupId: access.group?.id ?? null,
        groupSlug: access.group?.slug ?? null,
      });
    }

    // Seats must never be free while people wait: heal the queue before counting.
    const promoted = await promoteWaitlist(client, meetupId, access.maxParticipants);
    const seats = await countSeats(client, meetupId);
    const full = isMeetupFull(seats.signedUp + seats.guests, access.maxParticipants);
    const status: ParticipantStatus = full ? 'waitlisted' : 'signed_up';
    await client.query(
      `/* meetup:join */ INSERT INTO meetup_participants (meetup_id, user_id, status, waitlisted_at)
       VALUES ($1, $2, $3, ${full ? 'NOW()' : 'NULL'})`,
      [meetupId, viewer, status]
    );
    // Signed up and waitlisted people both read and write the meetup chat.
    await syncMeetupChatMembers(client, [meetupId], [viewer]);
    const counts = seatCountsToApi(await countSeats(client, meetupId), access.maxParticipants);
    const position = full ? await getWaitlistPosition(client, meetupId, viewer) : null;

    const organizer = access.createdBy;
    const notifyOrganizer =
      organizer && organizer !== viewer && !(await isBlockedEitherWay(viewer, organizer, client)) ? organizer : null;
    return { ok: true, status, waitlistPosition: position, changed: true, counts, meetup, notifyOrganizer, promoted };
  });
}

// ── Leave ────────────────────────────────────────────────────────────────────────

export type LeaveResult =
  | MeetupFailure
  | { ok: true; left: boolean; counts: MeetupCounts; meetup: MeetupRef; promoted: string[] };

/**
 * DELETE rsvp: give up the seat (or the queue place). Idempotent (`left: false` when not in).
 * The organiser cannot leave (409 organizer_cannot_leave: cancel the meetup instead). Once
 * started or finished → 409 meetup_closed. Guests I brought leave with me. The freed seats go
 * to the waitlist.
 */
export async function leaveMeetup(viewer: string, meetupId: string): Promise<LeaveResult> {
  return withTransaction(async (client) => {
    const access = await getMeetupAccess(viewer, meetupId, client, { forUpdate: true });
    if (!access || !access.visible) return meetupFailures.notFound();
    const meetup = meetupRef(access);

    if (!access.myStatus) {
      const counts = seatCountsToApi(await countSeats(client, meetupId), access.maxParticipants);
      return { ok: true, left: false, counts, meetup, promoted: [] };
    }
    if (access.isOrganizer) return meetupFailures.conflict('organizer_cannot_leave');
    if (access.status === 'in_progress' || access.status === 'finished') {
      return meetupFailures.conflict('meetup_closed', { status: access.status });
    }

    await client.query('/* meetup:leave */ DELETE FROM meetup_participants WHERE meetup_id = $1 AND user_id = $2', [
      meetupId,
      viewer,
    ]);
    await client.query('/* meetup:leave-guests */ DELETE FROM meetup_guests WHERE meetup_id = $1 AND added_by = $2', [
      meetupId,
      viewer,
    ]);
    // Leaves the chat unless they also manage the meetup's group.
    await syncMeetupChatMembers(client, [meetupId], [viewer]);
    const promoted =
      access.status === 'scheduled' ? await promoteWaitlist(client, meetupId, access.maxParticipants) : [];
    const counts = seatCountsToApi(await countSeats(client, meetupId), access.maxParticipants);
    return { ok: true, left: true, counts, meetup, promoted };
  });
}

// ── Guests ───────────────────────────────────────────────────────────────────────

export type AddGuestResult = MeetupFailure | { ok: true; guest: MeetupGuest; counts: MeetupCounts };

/**
 * POST guests: a person without an account takes a seat. Signed-up participants may bring up to
 * MEETUP_MAX_GUESTS_PER_PARTICIPANT (409 guest_limit); the organiser and group admins are only
 * bound by the cap. Guests never wait: full → 409 meetup_full.
 */
export async function addGuest(
  viewer: string,
  meetupId: string,
  name: string,
  now: Date = new Date()
): Promise<AddGuestResult> {
  return withTransaction(async (client) => {
    const access = await getMeetupAccess(viewer, meetupId, client, { forUpdate: true });
    if (!access || !access.visible) return meetupFailures.notFound();
    if (access.status === 'cancelled') return meetupFailures.conflict('meetup_cancelled');
    if (!isOpenForSignUp(access, now)) return meetupFailures.conflict('meetup_closed', { status: access.status });
    if (!access.canManage && access.myStatus !== 'signed_up') return meetupFailures.forbidden('not_participant');

    if (!access.canManage) {
      const mine = await client.query<{ count: string }>(
        '/* meetup:my-guests */ SELECT COUNT(*) AS count FROM meetup_guests WHERE meetup_id = $1 AND added_by = $2',
        [meetupId, viewer]
      );
      if (Number(mine.rows[0]?.count ?? 0) >= MEETUP_MAX_GUESTS_PER_PARTICIPANT) {
        return meetupFailures.conflict('guest_limit', { max: MEETUP_MAX_GUESTS_PER_PARTICIPANT });
      }
    }
    const seats = await countSeats(client, meetupId);
    if (isMeetupFull(seats.signedUp + seats.guests, access.maxParticipants)) return meetupFailures.conflict('meetup_full');

    const inserted = await client.query<Parameters<typeof toGuest>[0]>(
      `/* meetup:add-guest */ INSERT INTO meetup_guests (meetup_id, name, added_by) VALUES ($1, $2, $3)
       RETURNING id, name, attendance_status, added_by, created_at`,
      [meetupId, name, viewer]
    );
    const counts = seatCountsToApi(await countSeats(client, meetupId), access.maxParticipants);
    return { ok: true, guest: toGuest(inserted.rows[0]), counts };
  });
}

export type RemoveGuestResult =
  | MeetupFailure
  | { ok: true; counts: MeetupCounts; meetup: MeetupRef; promoted: string[] };

/** DELETE guests/:guestId — whoever brought them, the organiser or group admins. */
export async function removeGuest(viewer: string, meetupId: string, guestId: string): Promise<RemoveGuestResult> {
  return withTransaction(async (client) => {
    const access = await getMeetupAccess(viewer, meetupId, client, { forUpdate: true });
    if (!access || !access.visible) return meetupFailures.notFound();
    const guest = await client.query<{ added_by: string | null }>(
      '/* meetup:guest */ SELECT added_by FROM meetup_guests WHERE id = $1 AND meetup_id = $2',
      [guestId, meetupId]
    );
    const row = guest.rows[0];
    if (!row) return meetupFailures.missing('guest_not_found');
    if (row.added_by !== viewer && !access.canManage) return meetupFailures.forbidden('not_allowed');
    if (access.status === 'in_progress' || access.status === 'finished') {
      return meetupFailures.conflict('meetup_closed', { status: access.status });
    }

    await client.query('/* meetup:remove-guest */ DELETE FROM meetup_guests WHERE id = $1 AND meetup_id = $2', [
      guestId,
      meetupId,
    ]);
    const promoted =
      access.status === 'scheduled' ? await promoteWaitlist(client, meetupId, access.maxParticipants) : [];
    const counts = seatCountsToApi(await countSeats(client, meetupId), access.maxParticipants);
    return { ok: true, counts, meetup: meetupRef(access), promoted };
  });
}
