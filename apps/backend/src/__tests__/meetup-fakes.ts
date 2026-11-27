import type { GroupMemberStatus, GroupRole } from '@rutamigo/config';
import { municipalityRow, summaryRow, USER_ID, type FakeResult } from './helpers';

/**
 * An in-memory meetup (with its group, participants, guests and comments) that the fake `query`
 * reads and mutates. Meetup statements are recognised by their `/* meetup:<name> *\/` tag;
 * shared helpers (profiles, blocks, groups, municipalities, notifications) by fragments.
 */

export const MEETUP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const OTHER_MEETUP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const M_GROUP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
export const GUEST_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
export const COMMENT_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
export const ROUTE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
export const NOW = new Date('2026-12-01T10:00:00Z');
export const FUTURE = new Date('2026-12-05T08:30:00Z');

export interface MeetupState {
  id: string;
  slug: string;
  sport: string;
  discipline: string | null;
  group_id: string | null;
  route_id: string | null;
  created_by: string | null;
  title: string;
  description: string | null;
  starts_at: Date;
  timezone: string;
  municipality_id: string;
  meeting_point_name: string | null;
  meeting_latitude: string | null;
  meeting_longitude: string | null;
  distance_km: string | null;
  elevation_gain_m: number | null;
  estimated_minutes: number | null;
  level: string | null;
  pace_min_sec_per_km: number | null;
  pace_max_sec_per_km: number | null;
  attributes: Record<string, unknown>;
  max_participants: number | null;
  visibility: string;
  status: string;
  started_at: Date | null;
  finished_at: Date | null;
  auto_closed_at: Date | null;
  cancelled_at: Date | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  strava_url: string | null;
}

export interface Participant {
  user_id: string;
  status: 'signed_up' | 'waitlisted';
  attendance_status: string;
  joined_at: Date;
  waitlisted_at: Date | null;
}

export interface Guest {
  id: string;
  name: string;
  added_by: string | null;
  attendance_status: string;
  created_at: Date;
}

export interface Comment {
  id: string;
  meetup_id: string;
  user_id: string;
  content: string;
  reply_to_id: string | null;
  created_at: Date;
}

export interface MWorld {
  profiles: Record<string, boolean>;
  meetup: MeetupState | null;
  group: {
    id: string;
    slug: string;
    name: string;
    is_active: boolean;
    visibility: string;
    join_policy: string;
    attendance_enabled: boolean;
    max_meetup_participants: number;
    show_join_confirmation: string;
    sports: string[];
  } | null;
  members: Record<string, { role: GroupRole; status: GroupMemberStatus }>;
  participants: Participant[];
  guests: Guest[];
  comments: Comment[];
  blocks: Set<string>;
  routes: Set<string>;
  municipalities: Set<string>;
  /** Rows the search statement returns. */
  searchRows: unknown[];
  /** Ticks for waitlisted_at / joined_at so queue order is deterministic. */
  clock: number;
}

export const baseMeetup = (overrides: Partial<MeetupState> = {}): MeetupState => ({
  id: MEETUP_ID,
  slug: 'trail-del-sabado-aaaaaaaa',
  sport: 'trail',
  discipline: 'short',
  group_id: null,
  route_id: null,
  created_by: USER_ID,
  title: 'Trail del sábado',
  description: null,
  starts_at: FUTURE,
  timezone: 'Europe/Madrid',
  municipality_id: '36057',
  meeting_point_name: 'Praza de España',
  meeting_latitude: '42.231000',
  meeting_longitude: '-8.712000',
  distance_km: '15.50',
  elevation_gain_m: 600,
  estimated_minutes: 120,
  level: 'intermediate',
  pace_min_sec_per_km: 330,
  pace_max_sec_per_km: 420,
  attributes: {},
  max_participants: 10,
  visibility: 'public',
  status: 'scheduled',
  started_at: null,
  finished_at: null,
  auto_closed_at: null,
  cancelled_at: null,
  cancellation_reason: null,
  cancelled_by: null,
  instagram_url: null,
  facebook_url: null,
  strava_url: null,
  ...overrides,
});

export const baseGroup = (overrides: Partial<NonNullable<MWorld['group']>> = {}): NonNullable<MWorld['group']> => ({
  id: M_GROUP_ID,
  slug: 'trail-vigo',
  name: 'Trail Vigo',
  is_active: true,
  visibility: 'public',
  join_policy: 'open',
  attendance_enabled: true,
  max_meetup_participants: 30,
  show_join_confirmation: 'ask',
  sports: ['trail'],
  ...overrides,
});

export function newMeetupWorld(overrides: Partial<MWorld> = {}): MWorld {
  return {
    profiles: { [USER_ID]: true },
    meetup: baseMeetup(),
    group: null,
    members: {},
    participants: [{ user_id: USER_ID, status: 'signed_up', attendance_status: 'signed_up', joined_at: new Date(1000), waitlisted_at: null }],
    guests: [],
    comments: [],
    blocks: new Set(),
    routes: new Set([ROUTE_ID]),
    municipalities: new Set(['36057', '36038']),
    searchRows: [],
    clock: 10_000,
    ...overrides,
  };
}

export const isBlocked = (w: MWorld, a: string, b: string) => w.blocks.has(`${a}|${b}`) || w.blocks.has(`${b}|${a}`);

const tag = (sql: string) => /^\s*\/\* meetup:([a-z-]+) \*\//.exec(sql)?.[1] ?? null;

export const signedUp = (w: MWorld) => w.participants.filter((p) => p.status === 'signed_up');
export const waitlisted = (w: MWorld) =>
  w.participants
    .filter((p) => p.status === 'waitlisted')
    .sort((a, b) => (a.waitlisted_at as Date).getTime() - (b.waitlisted_at as Date).getTime() || a.user_id.localeCompare(b.user_id));

/** Adds people to the world (profile + participant row). */
export function addParticipant(w: MWorld, userId: string, status: Participant['status'] = 'signed_up') {
  w.profiles[userId] = true;
  const at = new Date(w.clock++);
  w.participants.push({
    user_id: userId,
    status,
    attendance_status: 'signed_up',
    joined_at: at,
    waitlisted_at: status === 'waitlisted' ? at : null,
  });
}

/** A detail / search row for the current meetup, as MEETUP_DETAIL_COLUMNS selects it. */
export function detailRow(w: MWorld) {
  const m = w.meetup as MeetupState;
  const g = w.group && m.group_id === w.group.id ? w.group : null;
  const mun = municipalityRow(m.municipality_id === '36038' ? { id: '36038', name: 'Pontevedra' } : {});
  return {
    ...m,
    municipality_name: mun.name,
    province_name: mun.province_name,
    province_code: mun.province_code,
    municipality_latitude: mun.latitude,
    municipality_longitude: mun.longitude,
    group_slug: g?.slug ?? null,
    group_name: g?.name ?? null,
    group_active: g?.is_active ?? null,
    group_visibility: g?.visibility ?? null,
    show_join_confirmation: g?.show_join_confirmation ?? null,
    attendance_enabled: g?.attendance_enabled ?? null,
    max_meetup_participants: g?.max_meetup_participants ?? null,
    main_image_path_base: null,
    organizer_name: 'Ana',
    signed_up_count: String(signedUp(w).length),
    waitlisted_count: String(waitlisted(w).length),
    guests_count: String(w.guests.length),
    route_id: m.route_id,
    route_slug: m.route_id ? 'ruta' : null,
    route_title: m.route_id ? 'Ruta' : null,
    created_at: new Date('2026-11-20T10:00:00Z'),
    updated_at: new Date('2026-11-20T10:00:00Z'),
    cursor_k: '2026-12-05T08:30:00.000000Z',
  };
}

/** Handles every statement the meetup libs (and the helpers they reuse) run. */
export function meetupHandler(w: MWorld) {
  return (sql: string, params: unknown[]): FakeResult | undefined => {
    const p = params as string[];
    const m = w.meetup;
    switch (tag(sql)) {
      case 'access': {
        if (!m || m.id !== p[0]) return { rows: [] };
        const viewer = p[1];
        const g = w.group && m.group_id === w.group.id ? w.group : null;
        const member = g ? w.members[viewer] : undefined;
        const mine = w.participants.find((x) => x.user_id === viewer);
        return {
          rows: [
            {
              ...m,
              group_slug: g?.slug ?? null,
              group_name: g?.name ?? null,
              group_active: g?.is_active ?? null,
              group_visibility: g?.visibility ?? null,
              attendance_enabled: g?.attendance_enabled ?? null,
              max_meetup_participants: g?.max_meetup_participants ?? null,
              member_role: member?.role ?? null,
              member_status: member?.status ?? null,
              my_status: mine?.status ?? null,
              blocked_with_organizer: !!m.created_by && m.created_by !== viewer && isBlocked(w, viewer, m.created_by),
            },
          ],
        };
      }
      case 'by-slug':
        return { rows: m && m.slug === p[0] ? [{ id: m.id }] : [] };
      case 'counts':
        return {
          rows: [
            {
              signed_up: String(signedUp(w).length),
              waitlisted: String(waitlisted(w).length),
              guests: String(w.guests.length),
            },
          ],
        };
      case 'waitlist-position': {
        const index = waitlisted(w).findIndex((x) => x.user_id === p[1]);
        return { rows: index >= 0 ? [{ position: String(index + 1) }] : [] };
      }
      case 'promote': {
        const next = waitlisted(w).slice(0, Number(params[1]));
        for (const x of next) {
          x.status = 'signed_up';
          x.waitlisted_at = null;
        }
        return { rows: next.map((x) => ({ user_id: x.user_id })) };
      }
      case 'participant-ids':
        return { rows: w.participants.filter((x) => x.user_id !== p[1]).map((x) => ({ user_id: x.user_id })) };
      case 'join': {
        if (w.participants.some((x) => x.user_id === p[1])) throw new Error('duplicate key meetup_participants_pkey');
        const at = new Date(w.clock++);
        w.participants.push({
          user_id: p[1],
          status: p[2] as Participant['status'],
          attendance_status: 'signed_up',
          joined_at: at,
          waitlisted_at: sql.includes('NOW()') ? at : null,
        });
        return { rowCount: 1 };
      }
      case 'leave':
        w.participants = w.participants.filter((x) => x.user_id !== p[1]);
        return { rowCount: 1 };
      case 'leave-guests':
        w.guests = w.guests.filter((g) => g.added_by !== p[1]);
        return { rowCount: 1 };
      case 'my-guests':
        return { rows: [{ count: String(w.guests.filter((g) => g.added_by === p[1]).length) }] };
      case 'add-guest': {
        const guest: Guest = {
          id: w.guests.length === 0 ? GUEST_ID : `${GUEST_ID.slice(0, -2)}${String(w.guests.length).padStart(2, '0')}`,
          name: p[1],
          added_by: p[2],
          attendance_status: 'signed_up',
          created_at: new Date(w.clock++),
        };
        w.guests.push(guest);
        return { rows: [guest] };
      }
      case 'guest': {
        const g = w.guests.find((x) => x.id === p[0]);
        return { rows: g ? [{ added_by: g.added_by }] : [] };
      }
      case 'remove-guest':
        w.guests = w.guests.filter((x) => x.id !== p[0]);
        return { rowCount: 1 };
      case 'group-context':
        return {
          rows:
            w.group && w.group.id === p[0] && w.group.is_active
              ? [{ max_meetup_participants: w.group.max_meetup_participants, visibility: w.group.visibility, sports: w.group.sports }]
              : [],
        };
      case 'route':
        return { rows: w.routes.has(p[0]) ? [{ id: p[0] }] : [] };
      case 'insert': {
        const v = params as unknown[];
        w.meetup = baseMeetup({
          id: v[0] as string,
          sport: v[1] as string,
          discipline: v[2] as string | null,
          group_id: v[3] as string | null,
          route_id: v[4] as string | null,
          created_by: v[5] as string,
          title: v[6] as string,
          slug: v[7] as string,
          description: v[8] as string | null,
          starts_at: new Date(v[9] as string),
          timezone: v[10] as string,
          municipality_id: v[11] as string,
          max_participants: v[22] as number,
          visibility: v[23] as string,
        });
        w.participants = [];
        return { rowCount: 1 };
      }
      case 'organizer-rsvp':
        w.participants.push({ user_id: p[1], status: 'signed_up', attendance_status: 'signed_up', joined_at: new Date(w.clock++), waitlisted_at: null });
        return { rowCount: 1 };
      case 'current':
        return { rows: m ? [{ ...m }] : [] };
      case 'update': {
        if (!m) return { rowCount: 0 };
        const v = params as unknown[];
        Object.assign(m, {
          discipline: v[1],
          route_id: v[2],
          title: v[3],
          description: v[4],
          starts_at: new Date(v[5] as string),
          timezone: v[6],
          municipality_id: v[7],
          meeting_point_name: v[8],
          meeting_latitude: v[9] === null ? null : String(v[9]),
          meeting_longitude: v[10] === null ? null : String(v[10]),
          distance_km: v[11] === null ? null : String(v[11]),
          elevation_gain_m: v[12],
          estimated_minutes: v[13],
          level: v[14],
          pace_min_sec_per_km: v[15],
          pace_max_sec_per_km: v[16],
          attributes: JSON.parse(v[17] as string),
          max_participants: v[18],
          visibility: v[19],
        });
        return { rowCount: 1 };
      }
      case 'cancel':
        Object.assign(m as MeetupState, { status: 'cancelled', cancelled_at: NOW, cancelled_by: p[1], cancellation_reason: p[2] });
        return { rowCount: 1 };
      case 'cancel-reason':
        (m as MeetupState).cancellation_reason = p[1];
        return { rowCount: 1 };
      case 'reactivate':
        Object.assign(m as MeetupState, { status: 'scheduled', cancelled_at: null, cancelled_by: null, cancellation_reason: null });
        return { rowCount: 1 };
      case 'start':
        Object.assign(m as MeetupState, { status: 'in_progress', started_at: new Date(p[1]) });
        return { rows: [{ started_at: new Date(p[1]), finished_at: null }] };
      case 'finish': {
        const mm = m as MeetupState;
        Object.assign(mm, { status: 'finished', started_at: mm.started_at ?? new Date(p[1]), finished_at: new Date(p[1]) });
        return { rows: [{ started_at: mm.started_at, finished_at: mm.finished_at }] };
      }
      case 'attendance-bulk':
        for (const x of w.participants) if (x.status === 'signed_up' && x.attendance_status === p[1]) x.attendance_status = p[2];
        return { rowCount: 1 };
      case 'attendance-bulk-guests':
        for (const g of w.guests) if (g.attendance_status === p[1]) g.attendance_status = p[2];
        return { rowCount: 1 };
      case 'participant': {
        const x = w.participants.find((y) => y.user_id === p[1]);
        return { rows: x ? [{ status: x.status }] : [] };
      }
      case 'attendance': {
        const x = w.participants.find((y) => y.user_id === p[1]);
        if (x) x.attendance_status = p[2];
        return { rowCount: x ? 1 : 0 };
      }
      case 'guest-attendance': {
        const g = w.guests.find((y) => y.id === p[1]);
        if (g) g.attendance_status = p[2];
        return { rowCount: g ? 1 : 0 };
      }
      case 'detail':
        return { rows: m && (p[0] === m.id || p[0] === m.slug) ? [detailRow(w)] : [] };
      case 'participants': {
        const rows = w.participants
          .filter((x) => x.status === p[2] && w.profiles[x.user_id] !== false && !isBlocked(w, p[0], x.user_id))
          .map((x, i) => ({
            ...summaryRow(x.user_id, `User ${x.user_id.slice(0, 4)}`),
            status: x.status,
            attendance_status: x.attendance_status,
            joined_at: x.joined_at,
            waitlisted_at: x.waitlisted_at,
            waitlist_position: x.status === 'waitlisted' ? String(waitlisted(w).indexOf(x) + 1) : null,
            sort_k: `2026-11-2${i}T10:00:00.000000Z`,
          }));
        return { rows: rows.slice(0, Number(params[5])) };
      }
      case 'guests':
        return { rows: w.guests.filter((g) => !g.added_by || !isBlocked(w, p[1], g.added_by)) };
      case 'my-attendance': {
        const x = w.participants.find((y) => y.user_id === p[1]);
        return { rows: x ? [{ attendance_status: x.attendance_status }] : [] };
      }
      case 'comments': {
        const rows = w.comments
          .filter((c) => c.meetup_id === p[1] && !isBlocked(w, p[0], c.user_id))
          .map((c) => ({
            ...summaryRow(c.user_id, `User ${c.user_id.slice(0, 4)}`),
            id: c.id,
            content: c.content,
            reply_to_id: c.reply_to_id,
            is_edited: false,
            created_at: c.created_at,
            updated_at: c.created_at,
            cursor_k: c.created_at.toISOString().replace('Z', '000Z'),
          }));
        return { rows: rows.slice(0, Number(params[4])) };
      }
      case 'comment-target': {
        const c = w.comments.find((x) => x.id === p[0] && x.meetup_id === p[1]);
        return { rows: c ? [{ user_id: c.user_id }] : [] };
      }
      case 'add-comment': {
        const id = `${COMMENT_ID.slice(0, -2)}${String(w.comments.length + 10)}`;
        const at = new Date(w.clock++);
        w.comments.push({ id, meetup_id: p[0], user_id: p[1], content: p[2], reply_to_id: p[3] ?? null, created_at: at });
        return { rows: [{ id, is_edited: false, created_at: at, updated_at: at }] };
      }
      case 'delete-comment':
        w.comments = w.comments.filter((c) => c.id !== p[0]);
        return { rowCount: 1 };
      case 'delete-comment-notifications':
        return { rowCount: 0 };
      case 'search':
        return { rows: w.searchRows };
      default:
        break;
    }

    // Shared helpers
    if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] };
    if (sql.includes('FROM profiles WHERE user_id = ANY')) {
      const ids = params[0] as string[];
      return { rows: ids.filter((id) => id in w.profiles).map((id) => ({ user_id: id, is_active: w.profiles[id] })) };
    }
    if (sql.includes('FROM profiles p') && sql.includes('WHERE p.user_id = $1')) {
      return { rows: p[0] in w.profiles ? [summaryRow(p[0], `User ${p[0].slice(0, 4)}`)] : [] };
    }
    if (sql.startsWith('SELECT 1 FROM blocked_users')) return { rows: isBlocked(w, p[0], p[1]) ? [{}] : [] };
    if (sql.includes('FROM municipalities WHERE id = $1')) {
      return { rows: w.municipalities.has(p[0]) ? [municipalityRow({ id: p[0] })] : [] };
    }
    if (sql.startsWith('SELECT slug FROM sports WHERE is_active')) {
      return { rows: (params[0] as string[]).map((slug) => ({ slug })) };
    }
    if (sql.startsWith('SELECT id, slug, name, visibility, join_policy FROM groups')) {
      return { rows: w.group && w.group.is_active && w.group.id === p[0] ? [w.group] : [] };
    }
    if (sql.includes('FROM (SELECT 1) one')) {
      const mem = w.members[p[1]];
      return { rows: [{ role: mem?.role ?? null, status: mem?.status ?? null, invitation_id: null }] };
    }
    return undefined;
  };
}
