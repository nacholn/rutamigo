import { ACCOUNT_EXPORT_VERSION, type AccountExport } from '@rutamigo/config';
import { query, type Queryable } from './db';
import { PRIVACY_SELECT, toPrivacySettings, type PrivacyRow } from './privacy';
import { iso } from './users';

/**
 * GET /api/private/me/export (docs/features/FEATURE_PRIVACY.md): everything the platform keeps
 * about the signed-in person, as one JSON document (AccountExport). Every query is scoped by the
 * token's user id ($1); other people appear only with id and name.
 */

const num = (v: string | number | null): number | null => (v === null ? null : Number(v));
const isoOrNull = (d: Date | string | null) => iso(d);
const isoReq = (d: Date | string) => iso(d) as string;

interface ProfileRow extends PrivacyRow {
  user_id: string;
  email: string;
  name: string;
  bio: string | null;
  avatar_path_base: string | null;
  date_of_birth: string | null;
  sex: string | null;
  locale: string;
  municipality_id: string | null;
  municipality_name: string | null;
  province_name: string | null;
  notification_preferences: Record<string, unknown> | null;
  accepted_terms_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
}

/** null when the user has no profile yet. */
export async function buildAccountExport(
  userId: string,
  now: Date = new Date(),
  db: Queryable = { query }
): Promise<AccountExport | null> {
  const profile = await db.query<ProfileRow>(
    `/* export:profile */ SELECT p.user_id, p.email, p.name, p.bio, p.avatar_path_base, p.date_of_birth, p.sex,
            p.locale, p.municipality_id, m.name AS municipality_name, m.province_name,
            p.notification_preferences, p.accepted_terms_at, p.last_login_at, p.created_at,
            ${PRIVACY_SELECT.split(', ').map((c) => `p.${c}`).join(', ')}
     FROM profiles p
     LEFT JOIN municipalities m ON m.id = p.municipality_id
     WHERE p.user_id = $1`,
    [userId]
  );
  const p = profile.rows[0];
  if (!p) return null;

  const [sports, friends, requests, blocks, groups, organised, attended, routes, messages, comments] = await Promise.all([
    db.query<{
      sport: string;
      level: string;
      discipline_slugs: string[];
      pace_sec_per_km: number | null;
      attributes: Record<string, unknown> | null;
      is_primary: boolean;
    }>(
      `/* export:sports */ SELECT sport, level, discipline_slugs, pace_sec_per_km, attributes, is_primary
       FROM profile_sports WHERE user_id = $1 ORDER BY is_primary DESC, sport`,
      [userId]
    ),
    db.query<{ user_id: string; name: string; created_at: Date }>(
      `/* export:friends */ SELECT f.friend_id AS user_id, fp.name, f.created_at
       FROM friendships f JOIN profiles fp ON fp.user_id = f.friend_id
       WHERE f.user_id = $1 ORDER BY f.created_at`,
      [userId]
    ),
    db.query<{
      id: string;
      direction: 'sent' | 'received';
      other_id: string;
      other_name: string;
      status: string;
      created_at: Date;
      responded_at: Date | null;
    }>(
      `/* export:friend-requests */ SELECT fr.id,
              CASE WHEN fr.requester_id = $1 THEN 'sent' ELSE 'received' END AS direction,
              op.user_id AS other_id, op.name AS other_name, fr.status, fr.created_at, fr.responded_at
       FROM friend_requests fr
       JOIN profiles op ON op.user_id = CASE WHEN fr.requester_id = $1 THEN fr.addressee_id ELSE fr.requester_id END
       WHERE fr.requester_id = $1 OR fr.addressee_id = $1
       ORDER BY fr.created_at`,
      [userId]
    ),
    db.query<{ user_id: string; name: string; created_at: Date }>(
      `/* export:blocks */ SELECT b.blocked_id AS user_id, bp.name, b.created_at
       FROM blocked_users b JOIN profiles bp ON bp.user_id = b.blocked_id
       WHERE b.blocker_id = $1 ORDER BY b.created_at`,
      [userId]
    ),
    db.query<{ group_id: string; slug: string; name: string; role: string; status: string; joined_at: Date | null }>(
      `/* export:groups */ SELECT g.id AS group_id, g.slug, g.name, gm.role, gm.status, gm.joined_at
       FROM group_members gm JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1 ORDER BY g.name`,
      [userId]
    ),
    db.query<{ id: string; slug: string; title: string; sport: string; starts_at: Date; status: string; created_at: Date }>(
      `/* export:meetups-organised */ SELECT id, slug, title, sport, starts_at, status, created_at
       FROM meetups WHERE created_by = $1 ORDER BY starts_at`,
      [userId]
    ),
    db.query<{
      id: string;
      slug: string;
      title: string;
      sport: string;
      starts_at: Date;
      meetup_status: string;
      status: string;
      attendance_status: string;
      joined_at: Date;
    }>(
      `/* export:meetups-attended */ SELECT m.id, m.slug, m.title, m.sport, m.starts_at, m.status AS meetup_status,
              mp.status, mp.attendance_status, mp.joined_at
       FROM meetup_participants mp JOIN meetups m ON m.id = mp.meetup_id
       WHERE mp.user_id = $1 ORDER BY m.starts_at`,
      [userId]
    ),
    db.query<{ id: string; slug: string; title: string; distance_km: string | number | null; created_at: Date }>(
      `/* export:routes */ SELECT id, slug, title, distance_km, created_at
       FROM routes WHERE created_by = $1 AND deleted_at IS NULL ORDER BY created_at`,
      [userId]
    ),
    db.query<{
      id: string;
      conversation_id: string;
      kind: string;
      body: string | null;
      image_path_base: string | null;
      created_at: Date;
      edited_at: Date | null;
      deleted_at: Date | null;
    }>(
      `/* export:messages */ SELECT msg.id::text AS id, msg.conversation_id, c.kind, msg.body, msg.image_path_base,
              msg.created_at, msg.edited_at, msg.deleted_at
       FROM messages msg JOIN conversations c ON c.id = msg.conversation_id
       WHERE msg.sender_id = $1 AND msg.kind = 'user'
       ORDER BY msg.created_at, msg.id`,
      [userId]
    ),
    db.query<{ id: string; meetup_id: string; content: string; created_at: Date; updated_at: Date }>(
      `/* export:comments */ SELECT id, meetup_id, content, created_at, updated_at
       FROM meetup_comments WHERE user_id = $1 ORDER BY created_at`,
      [userId]
    ),
  ]);

  return {
    exportVersion: ACCOUNT_EXPORT_VERSION,
    generatedAt: now.toISOString(),
    profile: {
      userId: p.user_id,
      email: p.email,
      name: p.name,
      bio: p.bio,
      avatarPathBase: p.avatar_path_base,
      dateOfBirth: p.date_of_birth,
      sex: p.sex,
      locale: p.locale,
      municipality: p.municipality_id
        ? { id: p.municipality_id, name: p.municipality_name ?? '', provinceName: p.province_name ?? '' }
        : null,
      acceptedTermsAt: isoOrNull(p.accepted_terms_at),
      lastLoginAt: isoOrNull(p.last_login_at),
      createdAt: isoReq(p.created_at),
    },
    sports: sports.rows.map((s) => ({
      sport: s.sport,
      level: s.level,
      disciplines: s.discipline_slugs,
      paceSecPerKm: s.pace_sec_per_km,
      attributes: s.attributes ?? {},
      isPrimary: s.is_primary,
    })),
    privacy: toPrivacySettings(p),
    notificationPreferences: p.notification_preferences ?? {},
    friends: friends.rows.map((f) => ({ userId: f.user_id, name: f.name, since: isoReq(f.created_at) })),
    friendRequests: requests.rows.map((r) => ({
      id: r.id,
      direction: r.direction,
      otherUserId: r.other_id,
      otherName: r.other_name,
      status: r.status,
      createdAt: isoReq(r.created_at),
      respondedAt: isoOrNull(r.responded_at),
    })),
    blockedUsers: blocks.rows.map((b) => ({ userId: b.user_id, name: b.name, blockedAt: isoReq(b.created_at) })),
    groups: groups.rows.map((g) => ({
      groupId: g.group_id,
      slug: g.slug,
      name: g.name,
      role: g.role,
      status: g.status,
      joinedAt: isoOrNull(g.joined_at),
    })),
    meetupsOrganized: organised.rows.map((m) => ({
      meetupId: m.id,
      slug: m.slug,
      title: m.title,
      sport: m.sport,
      startsAt: isoReq(m.starts_at),
      status: m.status,
      createdAt: isoReq(m.created_at),
    })),
    meetupsAttended: attended.rows.map((m) => ({
      meetupId: m.id,
      slug: m.slug,
      title: m.title,
      sport: m.sport,
      startsAt: isoReq(m.starts_at),
      meetupStatus: m.meetup_status,
      participantStatus: m.status,
      attendanceStatus: m.attendance_status,
      joinedAt: isoReq(m.joined_at),
    })),
    routesCreated: routes.rows.map((r) => ({
      routeId: r.id,
      slug: r.slug,
      title: r.title,
      distanceKm: num(r.distance_km),
      createdAt: isoReq(r.created_at),
    })),
    chatMessages: messages.rows.map((m) => ({
      id: String(m.id),
      conversationId: m.conversation_id,
      conversationKind: m.kind,
      body: m.body,
      imagePathBase: m.image_path_base,
      createdAt: isoReq(m.created_at),
      editedAt: isoOrNull(m.edited_at),
      deletedAt: isoOrNull(m.deleted_at),
    })),
    meetupComments: comments.rows.map((c) => ({
      id: c.id,
      meetupId: c.meetup_id,
      content: c.content,
      createdAt: isoReq(c.created_at),
      updatedAt: isoReq(c.updated_at),
    })),
  };
}

/** `rutamigo-export-YYYY-MM-DD.json` (UTC date of the export). */
export const exportFileName = (now: Date): string => `rutamigo-export-${now.toISOString().slice(0, 10)}.json`;
