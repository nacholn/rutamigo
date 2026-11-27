import type { GroupMemberStatus, GroupRole } from '@rutamigo/config';
import { municipalityRow, summaryRow, USER_ID, type FakeResult } from './helpers';

/**
 * An in-memory group with meetup series and their occurrences that the fake `query` reads and
 * mutates. Series statements are recognised by their `/* series:<name> *\/` tag; the meetup
 * helpers they reuse by `/* meetup:<name> *\/`; group / profile helpers by fragments.
 */

export const S_GROUP_ID = 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0';
export const SERIES_ID = '5e5e5e5e-5e5e-4e5e-8e5e-5e5e5e5e5e5e';
/** Tuesday 2026-12-01, 11:00 in Madrid. */
export const S_NOW = new Date('2026-12-01T10:00:00Z');

export interface SeriesState {
  id: string;
  group_id: string;
  created_by: string | null;
  sport: string;
  discipline: string | null;
  route_id: string | null;
  title: string;
  description: string | null;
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
  instagram_url: string | null;
  facebook_url: string | null;
  strava_url: string | null;
  frequency: string;
  interval_weeks: number;
  weekdays: number[];
  local_time: string;
  timezone: string;
  starts_on: string;
  ends_on: string | null;
  horizon_days: number;
  is_active: boolean;
  paused_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface OccParticipant {
  user_id: string;
  status: 'signed_up' | 'waitlisted';
  waitlisted_at: Date | null;
}

export interface Occurrence {
  id: string;
  slug: string;
  series_id: string;
  series_occurrence_date: string;
  series_detached: boolean;
  starts_at: Date;
  status: string;
  created_by: string | null;
  title: string;
  municipality_id: string;
  meeting_point_name: string | null;
  meeting_latitude: string | null;
  meeting_longitude: string | null;
  max_participants: number | null;
  visibility: string;
  cancellation_reason: string | null;
  participants: OccParticipant[];
  guests: number;
  comments: number;
}

export interface SWorld {
  profiles: Record<string, boolean>;
  group: {
    id: string;
    slug: string;
    name: string;
    is_active: boolean;
    visibility: string;
    join_policy: string;
    max_meetup_participants: number;
    sports: string[];
  };
  members: Record<string, { role: GroupRole; status: GroupMemberStatus }>;
  series: SeriesState[];
  meetups: Occurrence[];
  /** The advisory try-lock answers false (another worker holds it). */
  lockBusy: boolean;
  seq: number;
}

export function newSeriesWorld(overrides: Partial<SWorld> = {}): SWorld {
  return {
    profiles: { [USER_ID]: true },
    group: {
      id: S_GROUP_ID,
      slug: 'trail-vigo',
      name: 'Trail Vigo',
      is_active: true,
      visibility: 'public',
      join_policy: 'open',
      max_meetup_participants: 30,
      sports: ['trail'],
    },
    members: { [USER_ID]: { role: 'owner', status: 'active' } },
    series: [],
    meetups: [],
    lockBusy: false,
    seq: 1,
    ...overrides,
  };
}

export const baseSeries = (overrides: Partial<SeriesState> = {}): SeriesState => ({
  id: SERIES_ID,
  group_id: S_GROUP_ID,
  created_by: USER_ID,
  sport: 'trail',
  discipline: null,
  route_id: null,
  title: 'Trail de los martes',
  description: null,
  municipality_id: '36057',
  meeting_point_name: 'Praza de España',
  meeting_latitude: null,
  meeting_longitude: null,
  distance_km: '12.00',
  elevation_gain_m: 400,
  estimated_minutes: null,
  level: null,
  pace_min_sec_per_km: null,
  pace_max_sec_per_km: null,
  attributes: {},
  max_participants: 20,
  visibility: 'public',
  instagram_url: null,
  facebook_url: null,
  strava_url: null,
  frequency: 'weekly',
  interval_weeks: 1,
  weekdays: [2, 4],
  local_time: '19:00',
  timezone: 'Europe/Madrid',
  starts_on: '2026-12-01',
  ends_on: null,
  horizon_days: 14,
  is_active: true,
  paused_at: null,
  created_at: new Date('2026-11-20T10:00:00Z'),
  updated_at: new Date('2026-11-20T10:00:00Z'),
  ...overrides,
});

const tag = (sql: string) => /^\s*\/\* (series|meetup):([a-z-]+) \*\//.exec(sql);
const hex = (n: number) => n.toString(16).padStart(12, '0');
export const occId = (n: number) => `0ccc0000-0000-4000-8000-${hex(n)}`;

export const occurrencesOf = (w: SWorld, seriesId = SERIES_ID) =>
  w.meetups.filter((m) => m.series_id === seriesId).sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime());

/** Adds someone to an occurrence (profile + member + sign-up). */
export function join(w: SWorld, meetupId: string, userId: string, status: OccParticipant['status'] = 'signed_up') {
  w.profiles[userId] = true;
  const m = w.meetups.find((x) => x.id === meetupId);
  if (!m) throw new Error('no such occurrence');
  m.participants.push({ user_id: userId, status, waitlisted_at: status === 'waitlisted' ? new Date(w.seq++) : null });
}

function seriesRow(w: SWorld, s: SeriesState, viewer: string | null, now: Date | null) {
  const g = w.group;
  const member = viewer ? w.members[viewer] : undefined;
  const creator = s.created_by ? w.members[s.created_by] : undefined;
  const next = now
    ? occurrencesOf(w, s.id).find((m) => m.status === 'scheduled' && m.starts_at.getTime() > now.getTime())
    : undefined;
  const mun = municipalityRow({ id: s.municipality_id });
  return {
    ...s,
    group_slug: g.slug,
    group_name: g.name,
    group_active: g.is_active,
    group_visibility: g.visibility,
    group_max_participants: g.max_meetup_participants,
    member_role: member?.role ?? null,
    member_status: member?.status ?? null,
    creator_active: !!s.created_by && w.profiles[s.created_by] === true && creator?.status === 'active',
    blocked_with_creator: false,
    municipality_name: mun.name,
    province_name: mun.province_name,
    route_slug: null,
    route_title: null,
    next_id: next?.id ?? null,
    next_slug: next?.slug ?? null,
    next_starts_at: next?.starts_at ?? null,
    cursor_k: s.created_at.toISOString().replace('Z', '000Z'),
  };
}

const UPDATE_KEYS = [
  'discipline',
  'route_id',
  'title',
  'description',
  'municipality_id',
  'meeting_point_name',
  'meeting_latitude',
  'meeting_longitude',
  'distance_km',
  'elevation_gain_m',
  'estimated_minutes',
  'level',
  'pace_min_sec_per_km',
  'pace_max_sec_per_km',
  'attributes',
  'max_participants',
  'visibility',
  'instagram_url',
  'facebook_url',
  'strava_url',
  'frequency',
  'interval_weeks',
  'weekdays',
  'local_time',
  'timezone',
  'starts_on',
  'ends_on',
  'horizon_days',
] as const;

const seats = (m: Occurrence) => ({
  signed_up: String(m.participants.filter((p) => p.status === 'signed_up').length),
  waitlisted: String(m.participants.filter((p) => p.status === 'waitlisted').length),
  guests: String(m.guests),
});

export function seriesHandler(w: SWorld) {
  return (sql: string, params: unknown[]): FakeResult | undefined => {
    const p = params as string[];
    const t = tag(sql);
    const name = t ? `${t[1]}:${t[2]}` : null;
    const find = (id: string) => w.series.find((s) => s.id === id);
    const meetup = (id: string) => w.meetups.find((m) => m.id === id);

    switch (name) {
      case 'series:lock':
        return { rows: [{}] };
      case 'series:try-lock':
        return { rows: [{ locked: !w.lockBusy }] };
      case 'series:row': {
        const s = find(p[0]);
        return { rows: s ? [seriesRow(w, s, p[1] ?? null, null)] : [] };
      }
      case 'series:detail': {
        const s = find(p[0]);
        return { rows: s ? [seriesRow(w, s, p[1], new Date(p[2]))] : [] };
      }
      case 'series:list': {
        const manager = params[3] as boolean;
        const rows = w.series
          .filter((s) => s.group_id === p[0] && (manager || s.is_active))
          .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
          .map((s) => seriesRow(w, s, p[1], new Date(p[2])));
        return { rows: rows.slice(0, Number(params[6])) };
      }
      case 'series:insert': {
        const v = params as unknown[];
        w.series.push(
          baseSeries({
            id: SERIES_ID,
            group_id: v[0] as string,
            created_by: v[1] as string,
            sport: v[2] as string,
            discipline: v[3] as string | null,
            route_id: v[4] as string | null,
            title: v[5] as string,
            description: v[6] as string | null,
            municipality_id: v[7] as string,
            meeting_point_name: v[8] as string | null,
            distance_km: v[11] === null ? null : String(v[11]),
            elevation_gain_m: v[12] as number | null,
            attributes: JSON.parse(v[17] as string),
            max_participants: v[18] as number,
            visibility: v[19] as string,
            frequency: v[23] as string,
            interval_weeks: v[24] as number,
            weekdays: v[25] as number[],
            local_time: v[26] as string,
            timezone: v[27] as string,
            starts_on: v[28] as string,
            ends_on: v[29] as string | null,
            horizon_days: v[30] as number,
          })
        );
        return { rows: [{ id: SERIES_ID }] };
      }
      case 'series:update': {
        const s = find(p[0]);
        if (!s) return { rowCount: 0 };
        UPDATE_KEYS.forEach((key, i) => {
          let value = params[i + 1];
          if (key === 'attributes') value = JSON.parse(value as string);
          if ((key === 'distance_km' || key === 'meeting_latitude' || key === 'meeting_longitude') && value !== null) {
            value = String(value);
          }
          (s as unknown as Record<string, unknown>)[key] = value;
        });
        return { rowCount: 1 };
      }
      case 'series:generate': {
        const s = find(p[0]);
        if (!s) return { rows: [] };
        const dates = params[1] as string[];
        const starts = params[2] as string[];
        const created: { id: string }[] = [];
        dates.forEach((d, i) => {
          if (w.meetups.some((m) => m.series_id === s.id && m.series_occurrence_date === d)) return;
          const id = occId(w.seq++);
          w.meetups.push({
            id,
            slug: `${p[3]}-${id.slice(0, 8)}`,
            series_id: s.id,
            series_occurrence_date: d,
            series_detached: false,
            starts_at: new Date(starts[i]),
            status: 'scheduled',
            created_by: s.created_by,
            title: s.title,
            municipality_id: s.municipality_id,
            meeting_point_name: s.meeting_point_name,
            meeting_latitude: s.meeting_latitude,
            meeting_longitude: s.meeting_longitude,
            max_participants: params[4] as number,
            visibility: params[5] as string,
            cancellation_reason: null,
            participants: s.created_by ? [{ user_id: s.created_by, status: 'signed_up', waitlisted_at: null }] : [],
            guests: 0,
            comments: 0,
          });
          created.push({ id });
        });
        return { rows: created };
      }
      case 'series:generated-at':
        return { rowCount: 1 };
      case 'series:candidates': {
        const today = '2026-12-01';
        return {
          rows: w.series
            .filter((s) => s.is_active && w.group.is_active && (!s.ends_on || s.ends_on >= today) && (!p[1] || s.id === p[1]))
            .map((s) => ({ id: s.id })),
        };
      }
      case 'series:future-lock': {
        const now = new Date(p[1]).getTime();
        return {
          rows: occurrencesOf(w, p[0])
            .filter(
              (m) =>
                !m.series_detached &&
                m.status === 'scheduled' &&
                m.starts_at.getTime() > now &&
                (!p[2] || m.series_occurrence_date > p[2])
            )
            .map((m) => ({ ...m })),
        };
      }
      case 'series:occupancy': {
        const ids = params[0] as string[];
        return {
          rows: ids.map((id) => {
            const m = meetup(id) as Occurrence;
            return {
              id,
              others: String(m.participants.filter((x) => x.user_id !== m.created_by).length),
              signed_up: seats(m).signed_up,
              guests: String(m.guests),
              comments: String(m.comments),
            };
          }),
        };
      }
      case 'series:delete-occurrences': {
        const ids = params[0] as string[];
        w.meetups = w.meetups.filter((m) => !ids.includes(m.id));
        return { rowCount: ids.length };
      }
      case 'series:cancel-occurrences': {
        for (const id of params[0] as string[]) {
          const m = meetup(id);
          if (m && m.status === 'scheduled') Object.assign(m, { status: 'cancelled', cancellation_reason: p[2] });
        }
        return { rowCount: 1 };
      }
      case 'series:update-occurrence': {
        const m = meetup(p[0]);
        const s = find(p[1]);
        if (!m || !s) return { rowCount: 0 };
        Object.assign(m, {
          title: s.title,
          municipality_id: s.municipality_id,
          meeting_point_name: s.meeting_point_name,
          meeting_latitude: s.meeting_latitude,
          meeting_longitude: s.meeting_longitude,
          starts_at: new Date(p[2]),
          max_participants: params[3],
          visibility: p[4],
        });
        return { rowCount: 1 };
      }
      case 'series:pause': {
        const s = find(p[0]) as SeriesState;
        Object.assign(s, { is_active: false, paused_at: S_NOW });
        return { rowCount: 1 };
      }
      case 'series:resume': {
        const s = find(p[0]) as SeriesState;
        Object.assign(s, { is_active: true, paused_at: null });
        return { rowCount: 1 };
      }
      case 'series:end': {
        (find(p[0]) as SeriesState).ends_on = p[1];
        return { rowCount: 1 };
      }
      case 'series:occurrences': {
        const now = new Date(p[1]).getTime();
        return {
          rows: occurrencesOf(w, p[0])
            .filter((m) => ['scheduled', 'cancelled'].includes(m.status) && m.starts_at.getTime() > now)
            .slice(0, Number(params[2]))
            .map((m) => ({
              ...m,
              signed_up_count: seats(m).signed_up,
              waitlisted_count: seats(m).waitlisted,
              guests_count: seats(m).guests,
            })),
        };
      }
      case 'meetup:participant-ids': {
        const m = meetup(p[0]);
        return { rows: (m?.participants ?? []).filter((x) => x.user_id !== p[1]).map((x) => ({ user_id: x.user_id })) };
      }
      case 'meetup:counts': {
        const m = meetup(p[0]);
        return { rows: [m ? seats(m) : { signed_up: '0', waitlisted: '0', guests: '0' }] };
      }
      case 'meetup:promote': {
        const m = meetup(p[0]);
        const queue = (m?.participants ?? [])
          .filter((x) => x.status === 'waitlisted')
          .sort((a, b) => (a.waitlisted_at as Date).getTime() - (b.waitlisted_at as Date).getTime())
          .slice(0, Number(params[1]));
        for (const x of queue) Object.assign(x, { status: 'signed_up', waitlisted_at: null });
        return { rows: queue.map((x) => ({ user_id: x.user_id })) };
      }
      case 'meetup:group-context':
        return {
          rows:
            w.group.id === p[0] && w.group.is_active
              ? [{ max_meetup_participants: w.group.max_meetup_participants, visibility: w.group.visibility, sports: w.group.sports }]
              : [],
        };
      case 'meetup:route':
        return { rows: [] };
      default:
        break;
    }

    if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] };
    if (sql.includes('FROM profiles WHERE user_id = ANY')) {
      const ids = params[0] as string[];
      return { rows: ids.filter((id) => id in w.profiles).map((id) => ({ user_id: id, is_active: w.profiles[id] })) };
    }
    if (sql.includes('FROM profiles p') && sql.includes('WHERE p.user_id = $1')) {
      return { rows: p[0] in w.profiles ? [summaryRow(p[0], `User ${p[0].slice(0, 4)}`)] : [] };
    }
    if (sql.includes('FROM municipalities WHERE id = $1')) {
      return { rows: ['36057', '36038'].includes(p[0]) ? [municipalityRow({ id: p[0] })] : [] };
    }
    if (sql.startsWith('SELECT slug FROM sports WHERE is_active')) {
      return { rows: (params[0] as string[]).map((slug) => ({ slug })) };
    }
    if (sql.startsWith('SELECT id, slug, name, visibility, join_policy FROM groups')) {
      return { rows: w.group.is_active && w.group.id === p[0] ? [w.group] : [] };
    }
    if (sql.includes('FROM (SELECT 1) one')) {
      const mem = w.members[p[1]];
      return { rows: [{ role: mem?.role ?? null, status: mem?.status ?? null, invitation_id: null }] };
    }
    return undefined;
  };
}
