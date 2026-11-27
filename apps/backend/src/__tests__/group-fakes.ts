import type { GroupMemberStatus, GroupRole } from '@rutamigo/config';
import { USER_ID, summaryRow, type FakeResult } from './helpers';

/**
 * An in-memory group the fake `query` reads and mutates, so route tests can assert the final
 * membership state as well as the SQL. Statements are recognised by distinctive fragments.
 */

export const GROUP_ID = '66666666-6666-4666-8666-666666666666';
export const INVITATION_ID = '77777777-7777-4777-8777-777777777777';
export const NEW_ID = '88888888-8888-4888-8888-888888888888';
export const SUGGESTION_ID = '99999999-9999-4999-8999-999999999999';
export const created = new Date('2026-11-20T10:00:00Z');

export interface Member {
  role: GroupRole;
  status: GroupMemberStatus;
}

export interface Invitation {
  id: string;
  group_id: string;
  inviter_id: string | null;
  invitee_id: string;
  status: string;
  responded_at: Date | null;
  group_active: boolean;
}

export interface World {
  /** userId → is_active */
  profiles: Record<string, boolean>;
  /** The caller is a platform admin (withAdmin). */
  admin: boolean;
  group: { id: string; slug: string; name: string; visibility: string; join_policy: string; is_active: boolean } | null;
  members: Record<string, Member>;
  invitations: Record<string, Invitation>;
  /** Pairs blocked (either way): `${a}|${b}` in any order. */
  blocks: Set<string>;
  /** Rows for list / detail queries, by key. */
  rows: Record<string, unknown[]>;
}

export function newWorld(overrides: Partial<World> = {}): World {
  return {
    profiles: {},
    admin: false,
    group: { id: GROUP_ID, slug: 'trail-vigo', name: 'Trail Vigo', visibility: 'public', join_policy: 'open', is_active: true },
    members: {},
    invitations: {},
    blocks: new Set(),
    rows: {},
    ...overrides,
  };
}

export const isBlocked = (w: World, a: string, b: string) => w.blocks.has(`${a}|${b}`) || w.blocks.has(`${b}|${a}`);

/** A GroupSummary / GroupDetail row as GROUP_DETAIL_COLUMNS selects it. */
export const groupRow = (overrides: Record<string, unknown> = {}) => ({
  id: GROUP_ID,
  slug: 'trail-vigo',
  name: 'Trail Vigo',
  type: 'local',
  visibility: 'public',
  join_policy: 'open',
  municipality_id: '36057',
  municipality_name: 'Vigo',
  province_name: 'Pontevedra',
  member_count: 3,
  main_image_path_base: null,
  sports: [{ sport: 'trail', levels: ['beginner'], discipline_slugs: ['ultra'], is_primary: true }],
  my_status: null,
  my_role: null,
  description: 'Salimos los sábados',
  website_url: null,
  instagram_url: null,
  max_meetup_participants: 49,
  attendance_enabled: true,
  sexes: null,
  show_join_confirmation: 'ask',
  created_at: created,
  ...overrides,
});

export const memberRow = (userId: string, name: string, role: GroupRole = 'member', status: GroupMemberStatus = 'active') => ({
  ...summaryRow(userId, name),
  role,
  status,
  joined_at: created,
  requested_at: null,
  sort_k: `${role === 'owner' ? 0 : role === 'admin' ? 1 : 2}${name}`,
});

/** Handles every statement of lib/groups, group-members and group-invitations. */
export function worldHandler(w: World) {
  return (sql: string, params: unknown[]): FakeResult | undefined => {
    const p = params as string[];
    // Auth wrappers
    if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] };
    if (sql.startsWith('SELECT is_admin')) return { rows: [{ is_admin: w.admin, is_active: true }] };
    if (sql.includes('FROM profiles WHERE user_id = ANY')) {
      const ids = params[0] as string[];
      return {
        rows: ids.filter((id) => id in w.profiles).map((id) => ({ user_id: id, is_active: w.profiles[id] })),
      };
    }
    // Group access
    if (sql.startsWith('SELECT id, slug, name, visibility, join_policy FROM groups')) {
      return { rows: w.group && w.group.is_active && w.group.id === p[0] ? [w.group] : [] };
    }
    if (sql.includes('FROM (SELECT 1) one')) {
      const m = w.members[p[1]];
      const inv = Object.values(w.invitations).find((i) => i.invitee_id === p[1] && i.status === 'pending');
      return { rows: [{ role: m?.role ?? null, status: m?.status ?? null, invitation_id: inv?.id ?? null }] };
    }
    if (sql.startsWith('SELECT id FROM groups WHERE id = $1 FOR UPDATE')) return { rows: w.group ? [{ id: w.group.id }] : [] };
    // Members
    if (sql.startsWith('SELECT role, status FROM group_members') || sql.startsWith('SELECT status FROM group_members')) {
      const m = w.members[p[1]];
      return { rows: m ? [m] : [] };
    }
    if (sql.startsWith('SELECT gm.user_id FROM group_members gm')) {
      return {
        rows: Object.entries(w.members)
          .filter(([id, m]) => m.status === 'active' && m.role !== 'member' && !isBlocked(w, id, p[1]))
          .map(([user_id]) => ({ user_id })),
      };
    }
    if (sql.startsWith('SELECT COUNT(*) AS count FROM group_members')) {
      const count = Object.entries(w.members).filter(([id, m]) => m.status === 'active' && id !== p[1]).length;
      return { rows: [{ count: String(count) }] };
    }
    if (sql.startsWith('INSERT INTO group_members')) {
      const user = p[1];
      const existing = w.members[user];
      if (sql.includes('ON CONFLICT') && existing) {
        w.members[user] = { role: (sql.includes('EXCLUDED.role') ? p[2] : existing.role) as GroupRole, status: 'active' };
      } else {
        const role: GroupRole = sql.includes("'owner'") ? 'owner' : sql.includes('$3, \'active\'') ? (p[2] as GroupRole) : 'member';
        w.members[user] = { role, status: sql.includes("'member', 'pending'") ? 'pending' : 'active' };
      }
      return { rowCount: 1 };
    }
    if (sql.startsWith("UPDATE group_members SET status = 'active'")) {
      w.members[p[1]] = { ...w.members[p[1]], status: 'active' };
      return { rowCount: 1 };
    }
    if (sql.startsWith("UPDATE group_members SET role = 'admin'")) {
      if (w.members[p[1]]) w.members[p[1]] = { ...w.members[p[1]], role: 'admin' };
      return { rowCount: 1 };
    }
    if (sql.startsWith("UPDATE group_members SET role = 'owner'")) {
      if (Object.values(w.members).some((m) => m.role === 'owner')) {
        throw new Error('duplicate key value violates unique constraint "group_members_one_owner_idx"');
      }
      w.members[p[1]] = { ...w.members[p[1]], role: 'owner' };
      return { rowCount: 1 };
    }
    if (sql.startsWith('UPDATE group_members SET role = $3')) {
      w.members[p[1]] = { ...w.members[p[1]], role: p[2] as GroupRole };
      return { rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM group_members')) {
      const had = p[1] in w.members;
      delete w.members[p[1]];
      return { rowCount: had ? 1 : 0 };
    }
    if (sql.includes('FROM group_members gm\n     JOIN profiles p')) {
      return { rows: (w.rows.members ?? []).filter((r) => !isBlocked(w, p[0], (r as { user_id: string }).user_id)) };
    }
    // Blocks
    if (sql.startsWith('SELECT 1 FROM blocked_users')) return { rows: isBlocked(w, p[0], p[1]) ? [{}] : [] };
    // Invitations
    if (sql.startsWith('SELECT id FROM group_invitations WHERE group_id')) {
      const inv = Object.values(w.invitations).find((i) => i.invitee_id === p[1] && i.status === 'pending');
      return { rows: inv ? [{ id: inv.id }] : [] };
    }
    if (sql.startsWith('INSERT INTO group_invitations')) {
      w.invitations[NEW_ID] = {
        id: NEW_ID,
        group_id: p[0],
        inviter_id: p[1],
        invitee_id: p[2],
        status: 'pending',
        responded_at: null,
        group_active: true,
      };
      return { rows: [{ id: NEW_ID }] };
    }
    if (sql.includes('FOR UPDATE OF gi')) {
      const inv = w.invitations[p[0]];
      return { rows: inv ? [inv] : [] };
    }
    if (sql.startsWith('UPDATE group_invitations SET status')) {
      const id = p[0];
      const status = sql.includes("'cancelled'") ? 'cancelled' : sql.includes("'accepted'") ? 'accepted' : p[1];
      w.invitations[id] = { ...w.invitations[id], status, responded_at: created };
      return { rows: [{ responded_at: created }], rowCount: 1 };
    }
    if (sql.includes('FROM group_invitations gi\n     JOIN groups g')) return { rows: w.rows.invitations ?? [] };
    return undefined;
  };
}

/** The signed-in user as most tests use it. */
export const VIEWER = USER_ID;
