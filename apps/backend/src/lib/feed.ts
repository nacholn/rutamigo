import {
  FEED_FRIENDS_GOING_MAX,
  FEED_LOOKBACK_DAYS,
  FEED_NEARBY_RADIUS_KM,
  FEED_PHOTOS_MAX,
  type FeedGroupRef,
  type FeedItem,
  type FeedMeetup,
  type FeedPage,
  type FeedPerson,
  type FeedPhoto,
  type FeedTab,
  type Visibility,
} from '@rutamigo/config';
import { query } from './db';
import { blockedEitherWaySql } from './blocks';
import { MEETUP_JOIN, MEETUP_SUMMARY_COLUMNS, PUBLIC_MEETUP_SQL, toMeetupSummary, viewerJoins, visibleMeetupSql, type MeetupSummaryRow } from './meetups';
import { getMunicipality, municipalitiesNear } from './municipalities';
import { cursorTimestampSql } from './pagination';
import { canSeeActivitySql } from './privacy';
import { iso } from './users';

/**
 * Social feed (GET /api/private/feed, docs/features/FEATURE_FEED.md).
 *
 * Two steps: (1) one UNION ALL of light per-type queries that only return keys (type, item key,
 * sort time `ts`, meetup / friend / group ids), paginated by keyset on (ts DESC, item_key DESC);
 * (2) hydration of the page: meetup summaries (+ route, friends going), photos, people, groups.
 *
 * Privacy: meetups always pass `visibleMeetupSql` (visibility, inactive groups, blocks with the
 * organiser); friends only appear when `canSeeActivitySql` lets the viewer see their activity
 * (that also drops inactive / deleted accounts and blocks either way); photo authors that are
 * inactive, deleted or blocked either way are skipped.
 *
 * Statements carry a leading `/* feed:<name> *\/` tag so tests can recognise them.
 */

// ── Cursor ───────────────────────────────────────────────────────────────────────

export interface FeedCursor {
  /** `ts` of the last item (UTC, microseconds). */
  k: string;
  /** item key of the last item (tie-breaker). */
  id: string;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ITEM_KEY_RE = new RegExp(`^(meetup:${UUID}|photos:${UUID}|attended:${UUID}:${UUID}|group_join:${UUID}:${UUID})$`);
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

export function encodeFeedCursor(cursor: FeedCursor): string {
  return Buffer.from(JSON.stringify({ k: cursor.k, id: cursor.id }), 'utf8').toString('base64url');
}

/** The cursor, or null when it is malformed or tampered (the route answers 400). */
export function decodeFeedCursor(raw: string): FeedCursor | null {
  if (!raw || raw.length > 512 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { k, id } = value as Record<string, unknown>;
  if (typeof k !== 'string' || !ISO_TS_RE.test(k) || Number.isNaN(Date.parse(k))) return null;
  if (typeof id !== 'string' || !ITEM_KEY_RE.test(id)) return null;
  return { k, id };
}

// ── Step 1: keys ─────────────────────────────────────────────────────────────────

/*
 * Parameters shared by every tab: $1 viewer, $2 now, $3 lookback start (NULL = none),
 * $4 cursor ts, $5 cursor item key, $6 limit + 1. nearby adds $7 province code,
 * $8 nearby municipality ids, $9 viewer sports (NULL = any).
 */

/** Friends of the viewer whose activity the viewer may see. */
const VISIBLE_FRIENDS_CTE = `vis_friends AS (
       SELECT fp.user_id FROM friendships f
       JOIN profiles fp ON fp.user_id = f.friend_id
       WHERE f.user_id = $1::uuid AND ${canSeeActivitySql('$1', 'fp')}
     )`;

const MEETUP_FROM = `FROM meetups m
       JOIN municipalities mmun ON mmun.id = m.municipality_id
       LEFT JOIN groups g ON g.id = m.group_id
       ${viewerJoins('$1')}`;

const KEY_COLUMNS = (type: string, key: string, ts: string, meetup: string, actor: string, group: string) =>
  `'${type}'::text AS type, ${key} AS item_key, ${ts} AS ts, ${meetup} AS meetup_id, ${actor} AS actor_id, ${group} AS group_id`;

const IN_MY_GROUP = `(g.is_active AND gm.status = 'active')`;
const IN_IT = `(m.created_by = $1::uuid OR mine.user_id IS NOT NULL)`;
const HAS_SEAT = `(m.created_by = $1::uuid OR mine.status = 'signed_up')`;
const UPCOMING = `m.status IN ('scheduled', 'in_progress') AND m.starts_at >= $2::timestamptz - INTERVAL '1 day'`;
const LOOKBACK = (column: string) => `($3::timestamptz IS NULL OR ${column} >= $3::timestamptz)`;
const NEARBY_AREA = `(mmun.province_code = $7::char(2) OR m.municipality_id = ANY($8::char(5)[]))
         AND ($9::text[] IS NULL OR m.sport = ANY($9::text[]))`;

/** Visible photos (author active, not deleted, no block) grouped per meetup, newest upload time. */
const photosByMeetup = (extra: string) => `(SELECT i.meetup_id, MAX(i.created_at) AS last_at
         FROM meetup_images i
         LEFT JOIN profiles ip ON ip.user_id = i.uploaded_by
         WHERE ${LOOKBACK('i.created_at')} AND i.created_at <= $2::timestamptz
           AND (i.uploaded_by IS NULL OR (ip.is_active AND ip.deleted_at IS NULL AND ${blockedEitherWaySql('$1', 'i.uploaded_by')}))
           ${extra}
         GROUP BY i.meetup_id) ph`;

const photosQuery = (extra: string, relevance: string) => `SELECT ${KEY_COLUMNS('photos', `'photos:' || m.id`, 'ph.last_at', 'm.id', 'NULL::uuid', 'NULL::uuid')}
       FROM ${photosByMeetup(extra)}
       JOIN meetups m ON m.id = ph.meetup_id
       JOIN municipalities mmun ON mmun.id = m.municipality_id
       LEFT JOIN groups g ON g.id = m.group_id
       ${viewerJoins('$1')}
       WHERE m.status <> 'cancelled' AND m.starts_at <= $2::timestamptz
         AND ${visibleMeetupSql('$1')} AND ${relevance}`;

function followingSql(): string {
  const friendGoing = `EXISTS (SELECT 1 FROM meetup_participants fpp JOIN vis_friends vf ON vf.user_id = fpp.user_id
                   WHERE fpp.meetup_id = m.id AND fpp.status = 'signed_up')`;
  return `WITH ${VISIBLE_FRIENDS_CTE}
     SELECT ${KEY_COLUMNS(
       'meetup',
       `'meetup:' || m.id`,
       `GREATEST(m.created_at, mine.joined_at, (SELECT MAX(fpp.joined_at) FROM meetup_participants fpp
          JOIN vis_friends vf ON vf.user_id = fpp.user_id WHERE fpp.meetup_id = m.id AND fpp.status = 'signed_up'))`,
       'm.id',
       'NULL::uuid',
       'NULL::uuid'
     )}
       ${MEETUP_FROM}
       WHERE ${UPCOMING} AND ${visibleMeetupSql('$1')}
         AND (${IN_IT} OR ${IN_MY_GROUP} OR ${friendGoing})
     UNION ALL
     ${photosQuery('', `(${HAS_SEAT} OR ${IN_MY_GROUP} OR ${friendGoing})`)}
     UNION ALL
     SELECT ${KEY_COLUMNS(
       'group_join',
       `'group_join:' || gj.group_id || ':' || gj.user_id`,
       'gj.joined_at',
       'NULL::uuid',
       'gj.user_id',
       'gj.group_id'
     )}
       FROM vis_friends vf
       JOIN group_members gj ON gj.user_id = vf.user_id AND gj.status = 'active'
       JOIN groups jg ON jg.id = gj.group_id AND jg.is_active
       WHERE ${LOOKBACK('gj.joined_at')} AND gj.joined_at <= $2::timestamptz
         AND (jg.visibility = 'public' OR EXISTS (SELECT 1 FROM group_members vm
              WHERE vm.group_id = jg.id AND vm.user_id = $1::uuid AND vm.status = 'active'))
     UNION ALL
     SELECT ${KEY_COLUMNS(
       'attended',
       `'attended:' || m.id || ':' || ap.user_id`,
       'COALESCE(m.finished_at, m.starts_at)',
       'm.id',
       'ap.user_id',
       'NULL::uuid'
     )}
       FROM vis_friends vf
       JOIN meetup_participants ap ON ap.user_id = vf.user_id AND ap.status = 'signed_up' AND ap.attendance_status <> 'no_show'
       JOIN meetups m ON m.id = ap.meetup_id AND m.status = 'finished'
       JOIN municipalities mmun ON mmun.id = m.municipality_id
       LEFT JOIN groups g ON g.id = m.group_id
       ${viewerJoins('$1')}
       WHERE ${LOOKBACK('COALESCE(m.finished_at, m.starts_at)')} AND ${visibleMeetupSql('$1')}`;
}

function nearbySql(): string {
  return `SELECT ${KEY_COLUMNS('meetup', `'meetup:' || m.id`, 'm.created_at', 'm.id', 'NULL::uuid', 'NULL::uuid')}
       ${MEETUP_FROM}
       WHERE m.status = 'scheduled' AND m.starts_at >= $2::timestamptz
         AND ${PUBLIC_MEETUP_SQL} AND ${visibleMeetupSql('$1')}
         AND ${NEARBY_AREA}
     UNION ALL
     ${photosQuery('', `${PUBLIC_MEETUP_SQL} AND ${NEARBY_AREA}`)}`;
}

function mineSql(): string {
  const myMeetups = `AND i.meetup_id IN (SELECT mp.meetup_id FROM meetup_participants mp
                         WHERE mp.user_id = $1::uuid AND mp.status = 'signed_up'
                       UNION SELECT om.id FROM meetups om WHERE om.created_by = $1::uuid)`;
  return `SELECT ${KEY_COLUMNS(
    'meetup',
    `'meetup:' || m.id`,
    `CASE WHEN m.status = 'finished' THEN COALESCE(m.finished_at, m.starts_at)
          ELSE GREATEST(m.created_at, mine.joined_at) END`,
    'm.id',
    'NULL::uuid',
    'NULL::uuid'
  )}
       ${MEETUP_FROM}
       WHERE ${IN_IT}
         AND ((${UPCOMING}) OR (m.status = 'finished' AND ${HAS_SEAT}))
     UNION ALL
     ${photosQuery(myMeetups, HAS_SEAT)}`;
}

const TAB_SQL: Record<FeedTab, () => string> = { following: followingSql, nearby: nearbySql, mine: mineSql };

interface KeyRow {
  type: FeedItem['type'];
  item_key: string;
  ts: Date;
  cursor_k: string;
  meetup_id: string | null;
  actor_id: string | null;
  group_id: string | null;
}

// ── Step 2: hydration ────────────────────────────────────────────────────────────

interface FeedMeetupRow extends MeetupSummaryRow {
  strava_url: string | null;
  route_id: string | null;
  route_slug: string | null;
  route_title: string | null;
  route_distance_km: string | number | null;
  route_elevation_gain_m: number | null;
  route_url: string | null;
  friends_going: { user_id: string; name: string; avatar_path_base: string | null }[] | null;
  friends_going_count: string | number;
}

const num = (v: string | number | null): number | null => (v === null ? null : Number(v));

export function toFeedMeetup(row: FeedMeetupRow, viewer: string): FeedMeetup {
  const summary = toMeetupSummary(row, viewer);
  return {
    ...summary,
    route: row.route_id
      ? {
          id: row.route_id,
          slug: row.route_slug ?? '',
          title: row.route_title ?? '',
          distanceKm: num(row.route_distance_km),
          elevationGainM: row.route_elevation_gain_m,
          url: row.route_url,
        }
      : null,
    stravaUrl: row.strava_url,
    goingCount: summary.counts.signedUp + summary.counts.guests,
    capacity: summary.counts.capacity,
    viewerStatus: row.my_status === 'signed_up' ? 'going' : row.my_status === 'waitlisted' ? 'waitlist' : 'none',
    friendsGoing: (row.friends_going ?? []).map((p) => ({
      userId: p.user_id,
      name: p.name,
      avatarPathBase: p.avatar_path_base,
    })),
    friendsGoingCount: Number(row.friends_going_count),
  };
}

async function loadMeetups(viewer: string, ids: string[]): Promise<Map<string, FeedMeetup>> {
  if (ids.length === 0) return new Map();
  const result = await query<FeedMeetupRow>(
    `/* feed:meetups */ SELECT ${MEETUP_SUMMARY_COLUMNS}, mine.status AS my_status, m.strava_url,
            r.id AS route_id, r.slug AS route_slug, r.title AS route_title,
            r.distance_km AS route_distance_km, r.elevation_gain_m AS route_elevation_gain_m, r.url AS route_url,
            fg.people AS friends_going, COALESCE(fg.n, 0) AS friends_going_count
     FROM meetups m
     ${MEETUP_JOIN}
     ${viewerJoins('$1')}
     LEFT JOIN routes r ON r.id = m.route_id AND r.deleted_at IS NULL
     LEFT JOIN LATERAL (
       SELECT COUNT(*) AS n,
              COALESCE(json_agg(json_build_object('user_id', x.user_id, 'name', x.name, 'avatar_path_base', x.avatar_path_base)
                                ORDER BY x.rn) FILTER (WHERE x.rn <= $3), '[]') AS people
       FROM (SELECT fp.user_id, fp.name, fp.avatar_path_base,
                    row_number() OVER (ORDER BY fpp.joined_at DESC, fp.user_id) AS rn
             FROM meetup_participants fpp
             JOIN friendships f ON f.user_id = $1::uuid AND f.friend_id = fpp.user_id
             JOIN profiles fp ON fp.user_id = fpp.user_id
             WHERE fpp.meetup_id = m.id AND fpp.status = 'signed_up' AND ${canSeeActivitySql('$1', 'fp')}) x
     ) fg ON TRUE
     WHERE m.id = ANY($2::uuid[])`,
    [viewer, ids, FEED_FRIENDS_GOING_MAX]
  );
  return new Map(result.rows.map((row) => [row.id, toFeedMeetup(row, viewer)]));
}

interface PhotoRow {
  meetup_id: string;
  id: string;
  image_path_base: string;
  uploaded_by: string | null;
  author_name: string | null;
  total: string | number;
}

async function loadPhotos(viewer: string, meetupIds: string[]): Promise<Map<string, { photos: FeedPhoto[]; total: number }>> {
  const out = new Map<string, { photos: FeedPhoto[]; total: number }>();
  if (meetupIds.length === 0) return out;
  const result = await query<PhotoRow>(
    `/* feed:photos */ SELECT x.meetup_id, x.id, x.image_path_base, x.uploaded_by, x.author_name, x.total
     FROM (SELECT i.meetup_id, i.id, i.image_path_base, i.uploaded_by, ip.name AS author_name,
                  row_number() OVER (PARTITION BY i.meetup_id ORDER BY i.created_at DESC, i.id DESC) AS rn,
                  COUNT(*) OVER (PARTITION BY i.meetup_id) AS total
           FROM meetup_images i
           LEFT JOIN profiles ip ON ip.user_id = i.uploaded_by
           WHERE i.meetup_id = ANY($2::uuid[])
             AND (i.uploaded_by IS NULL OR (ip.is_active AND ip.deleted_at IS NULL AND ${blockedEitherWaySql('$1', 'i.uploaded_by')}))) x
     WHERE x.rn <= $3
     ORDER BY x.meetup_id, x.rn`,
    [viewer, meetupIds, FEED_PHOTOS_MAX]
  );
  for (const row of result.rows) {
    const entry = out.get(row.meetup_id) ?? { photos: [], total: Number(row.total) };
    entry.photos.push({
      id: row.id,
      pathBase: row.image_path_base,
      authorId: row.uploaded_by,
      authorName: row.uploaded_by ? row.author_name : null,
    });
    out.set(row.meetup_id, entry);
  }
  return out;
}

async function loadPeople(ids: string[]): Promise<Map<string, FeedPerson>> {
  if (ids.length === 0) return new Map();
  const result = await query<{ user_id: string; name: string; avatar_path_base: string | null }>(
    `/* feed:people */ SELECT user_id, name, avatar_path_base FROM profiles WHERE user_id = ANY($1::uuid[])`,
    [ids]
  );
  return new Map(
    result.rows.map((r) => [r.user_id, { userId: r.user_id, name: r.name, avatarPathBase: r.avatar_path_base }])
  );
}

async function loadGroups(ids: string[]): Promise<Map<string, FeedGroupRef>> {
  if (ids.length === 0) return new Map();
  const result = await query<{
    id: string;
    slug: string;
    name: string;
    visibility: Visibility;
    main_image_path_base: string | null;
    member_count: string | number;
  }>(
    `/* feed:groups */ SELECT id, slug, name, visibility, main_image_path_base, member_count
     FROM groups WHERE id = ANY($1::uuid[])`,
    [ids]
  );
  return new Map(
    result.rows.map((r) => [
      r.id,
      {
        id: r.id,
        slug: r.slug,
        name: r.name,
        visibility: r.visibility,
        mainImagePathBase: r.main_image_path_base,
        memberCount: Number(r.member_count),
      },
    ])
  );
}

// ── Entry point ──────────────────────────────────────────────────────────────────

interface ViewerContext {
  provinceCode: string;
  nearIds: string[];
  sports: string[] | null;
}

/** nearby needs the viewer's town; null when they have none (empty feed). */
async function nearbyContext(viewer: string): Promise<ViewerContext | null> {
  const result = await query<{ municipality_id: string | null; sports: string[] | null }>(
    `/* feed:viewer */ SELECT p.municipality_id,
            (SELECT array_agg(ps.sport ORDER BY ps.sport) FROM profile_sports ps WHERE ps.user_id = p.user_id) AS sports
     FROM profiles p WHERE p.user_id = $1`,
    [viewer]
  );
  const row = result.rows[0];
  if (!row?.municipality_id) return null;
  const town = await getMunicipality(row.municipality_id);
  if (!town) return null;
  const near = await municipalitiesNear(town, FEED_NEARBY_RADIUS_KM, 500);
  return {
    provinceCode: town.provinceCode,
    nearIds: near.map((m) => m.id),
    sports: row.sports && row.sports.length > 0 ? row.sports : null,
  };
}

export interface FeedOptions {
  tab: FeedTab;
  limit: number;
  cursor: FeedCursor | null;
}

export async function getFeed(viewer: string, { tab, limit, cursor }: FeedOptions, now: Date = new Date()): Promise<FeedPage> {
  const params: unknown[] = [
    viewer,
    now.toISOString(),
    tab === 'mine' ? null : new Date(now.getTime() - FEED_LOOKBACK_DAYS * 86_400_000).toISOString(),
    cursor?.k ?? null,
    cursor?.id ?? null,
    limit + 1,
  ];
  if (tab === 'nearby') {
    const ctx = await nearbyContext(viewer);
    if (!ctx) return { items: [], nextCursor: null };
    params.push(ctx.provinceCode, ctx.nearIds, ctx.sports);
  }

  const keys = await query<KeyRow>(
    `/* feed:${tab} */ SELECT f.*, ${cursorTimestampSql('f.ts')} AS cursor_k
     FROM (${TAB_SQL[tab]()}) f
     WHERE f.ts IS NOT NULL
       AND ($4::timestamptz IS NULL OR (f.ts, f.item_key) < ($4::timestamptz, $5::text))
     ORDER BY f.ts DESC, f.item_key DESC
     LIMIT $6`,
    params
  );

  const hasMore = keys.rows.length > limit;
  const page = hasMore ? keys.rows.slice(0, limit) : keys.rows;

  const meetupIds = [...new Set(page.map((r) => r.meetup_id).filter((id): id is string => id !== null))];
  const photoIds = page.filter((r) => r.type === 'photos').map((r) => r.meetup_id as string);
  const actorIds = [...new Set(page.map((r) => r.actor_id).filter((id): id is string => id !== null))];
  const groupIds = [...new Set(page.map((r) => r.group_id).filter((id): id is string => id !== null))];

  const [meetups, photos, people, groups] = await Promise.all([
    loadMeetups(viewer, meetupIds),
    loadPhotos(viewer, photoIds),
    loadPeople(actorIds),
    loadGroups(groupIds),
  ]);

  const items: FeedItem[] = [];
  for (const row of page) {
    const base = { id: row.item_key, ts: iso(row.ts) as string };
    const meetup = row.meetup_id ? meetups.get(row.meetup_id) : undefined;
    const friend = row.actor_id ? people.get(row.actor_id) : undefined;
    if (row.type === 'meetup' && meetup) items.push({ ...base, type: 'meetup', meetup });
    else if (row.type === 'photos' && meetup) {
      const p = photos.get(row.meetup_id as string);
      if (p && p.photos.length > 0) items.push({ ...base, type: 'photos', meetup, photos: p.photos, photoCount: p.total });
    } else if (row.type === 'attended' && meetup && friend) items.push({ ...base, type: 'attended', friend, meetup });
    else if (row.type === 'group_join' && friend && row.group_id) {
      const group = groups.get(row.group_id);
      if (group) items.push({ ...base, type: 'group_join', friend, group });
    }
  }

  const last = page[page.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeFeedCursor({ k: last.cursor_k, id: last.item_key }) : null,
  };
}
