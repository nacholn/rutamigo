import type { ConversationKind, DbEvent, GroupRole, MeetupStatus } from '@rutamigo/config';
import { OTHER_USER_ID, THIRD_USER_ID, USER_ID, summaryRow, type FakeResult } from './helpers';

/**
 * An in-memory chat the fake `query` reads and mutates. Statements are recognised by their
 * `/* chat:<name> *\/` tag (plus notify()'s and withAuth's own statements), so route tests can
 * assert both the responses and the final state.
 */

export const FOURTH_USER_ID = '55555555-5555-4555-8555-555555555555';
export const DM_ID = 'd0000000-0000-4000-8000-0000000000d1';
export const GROUP_CONV_ID = 'c0000000-0000-4000-8000-0000000000c1';
export const MEETUP_CONV_ID = 'e0000000-0000-4000-8000-0000000000e1';
export const OTHER_CONV_ID = 'f0000000-0000-4000-8000-0000000000f1';
export const CHAT_GROUP_ID = '66666666-6666-4666-8666-666666666666';
export const CHAT_MEETUP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

export interface FConversation {
  id: string;
  kind: ConversationKind;
  group_id: string | null;
  meetup_id: string | null;
  low: string | null;
  high: string | null;
  last_message_id: number | null;
  last_message_at: Date | null;
  created_at: Date;
}

export interface FMember {
  conversation_id: string;
  user_id: string;
  left_at: Date | null;
  last_read: number | null;
  last_read_at: Date | null;
  muted_until: Date | null;
  joined_at: Date;
}

export interface FMessage {
  id: number;
  conversation_id: string;
  sender_id: string | null;
  kind: 'user' | 'system';
  body: string | null;
  image_path_base: string | null;
  reply_to_id: number | null;
  system_code: string | null;
  subject_id: string | null;
  data: Record<string, unknown>;
  edited_at: Date | null;
  deleted_at: Date | null;
  deleted_by: string | null;
  created_at: Date;
}

export interface CWorld {
  /** userId → { name, active } */
  profiles: Record<string, { name: string; active: boolean }>;
  /** `a|b` both directions. */
  friendships: Set<string>;
  /** `blocker|blocked`. */
  blocks: Set<string>;
  conversations: Record<string, FConversation>;
  group: { id: string; slug: string; name: string; is_active: boolean; roles: Record<string, GroupRole> };
  meetup: { id: string; slug: string; title: string; status: MeetupStatus; created_by: string; group_id: string | null };
  members: FMember[];
  messages: FMessage[];
  reactions: { message_id: number; user_id: string; emoji: string; created_at: Date }[];
  /** Unread `conversation` notifications per user (for the read test). */
  conversationNotifications: { user_id: string; related_id: string; is_read: boolean }[];
  published: DbEvent[];
  /** Parameters of every notify() statement. */
  notifyCalls: unknown[][];
  /** Messages the rate limit counts as "recent" for each sender (on top of the real ones). */
  recentExtra: Record<string, number>;
  nextId: number;
  clock: number;
}

const T0 = new Date('2026-11-28T09:00:00Z').getTime();

export function friends(w: CWorld, a: string, b: string) {
  w.friendships.add(`${a}|${b}`);
  w.friendships.add(`${b}|${a}`);
}

export const isBlocked = (w: CWorld, a: string | null, b: string | null) =>
  !!a && !!b && (w.blocks.has(`${a}|${b}`) || w.blocks.has(`${b}|${a}`));

export function newChatWorld(): CWorld {
  const w: CWorld = {
    profiles: {
      [USER_ID]: { name: 'Ana', active: true },
      [OTHER_USER_ID]: { name: 'Bea', active: true },
      [THIRD_USER_ID]: { name: 'Carlos', active: true },
      [FOURTH_USER_ID]: { name: 'Dani', active: true },
    },
    friendships: new Set(),
    blocks: new Set(),
    conversations: {},
    group: { id: CHAT_GROUP_ID, slug: 'trail-vigo', name: 'Trail Vigo', is_active: true, roles: {} },
    meetup: {
      id: CHAT_MEETUP_ID,
      slug: 'tirada-larga-aaaaaaaa',
      title: 'Tirada larga',
      status: 'scheduled',
      created_by: OTHER_USER_ID,
      group_id: CHAT_GROUP_ID,
    },
    members: [],
    messages: [],
    reactions: [],
    conversationNotifications: [],
    published: [],
    notifyCalls: [],
    recentExtra: {},
    nextId: 1,
    clock: T0,
  };
  const [low, high] = [USER_ID, OTHER_USER_ID].sort();
  const created = new Date(T0 - 86_400_000);
  w.conversations[DM_ID] = { id: DM_ID, kind: 'dm', group_id: null, meetup_id: null, low, high, last_message_id: null, last_message_at: null, created_at: created };
  w.conversations[GROUP_CONV_ID] = { id: GROUP_CONV_ID, kind: 'group', group_id: CHAT_GROUP_ID, meetup_id: null, low: null, high: null, last_message_id: null, last_message_at: null, created_at: created };
  w.conversations[MEETUP_CONV_ID] = { id: MEETUP_CONV_ID, kind: 'meetup', group_id: null, meetup_id: CHAT_MEETUP_ID, low: null, high: null, last_message_id: null, last_message_at: null, created_at: created };
  w.conversations[OTHER_CONV_ID] = { id: OTHER_CONV_ID, kind: 'group', group_id: 'other-group', meetup_id: null, low: null, high: null, last_message_id: null, last_message_at: null, created_at: created };
  friends(w, USER_ID, OTHER_USER_ID);
  w.group.roles = { [USER_ID]: 'member', [OTHER_USER_ID]: 'owner', [THIRD_USER_ID]: 'member' };
  for (const [conv, users] of [
    [DM_ID, [USER_ID, OTHER_USER_ID]],
    [GROUP_CONV_ID, [USER_ID, OTHER_USER_ID, THIRD_USER_ID]],
    [MEETUP_CONV_ID, [USER_ID, OTHER_USER_ID]],
    [OTHER_CONV_ID, [OTHER_USER_ID]],
  ] as const) {
    for (const user_id of users) {
      w.members.push({ conversation_id: conv, user_id, left_at: null, last_read: null, last_read_at: null, muted_until: null, joined_at: created });
    }
  }
  return w;
}

export const member = (w: CWorld, conv: string, user: string) =>
  w.members.find((m) => m.conversation_id === conv && m.user_id === user && !m.left_at) ?? null;

/** Adds a message as if it had been posted (bumps the conversation). */
export function addMessage(w: CWorld, conv: string, sender: string | null, body: string | null, extra: Partial<FMessage> = {}): FMessage {
  const message: FMessage = {
    id: w.nextId++,
    conversation_id: conv,
    sender_id: sender,
    kind: 'user',
    body,
    image_path_base: null,
    reply_to_id: null,
    system_code: null,
    subject_id: null,
    data: {},
    edited_at: null,
    deleted_at: null,
    deleted_by: null,
    created_at: new Date(w.clock++),
    ...extra,
  };
  w.messages.push(message);
  const c = w.conversations[conv];
  if (!c.last_message_id || c.last_message_id < message.id) {
    c.last_message_id = message.id;
    c.last_message_at = message.created_at;
  }
  return message;
}

const otherOf = (c: FConversation, viewer: string) => (c.low === viewer ? c.high : c.low);
const roleOf = (w: CWorld, c: FConversation, user: string): GroupRole | null => {
  const groupId = c.group_id ?? (c.meetup_id ? w.meetup.group_id : null);
  return groupId === w.group.id ? (w.group.roles[user] ?? null) : null;
};

function unread(w: CWorld, c: FConversation, m: FMember, viewer: string): number {
  return Math.min(
    100,
    w.messages.filter(
      (x) =>
        x.conversation_id === c.id &&
        x.id > (m.last_read ?? 0) &&
        x.kind === 'user' &&
        !x.deleted_at &&
        x.sender_id !== viewer &&
        !isBlocked(w, viewer, x.sender_id)
    ).length
  );
}

function visible(w: CWorld, c: FConversation, viewer: string): boolean {
  if (c.kind === 'group' && (c.group_id !== w.group.id || !w.group.is_active)) return c.group_id === 'other-group';
  if (c.kind === 'dm' && isBlocked(w, viewer, otherOf(c, viewer))) return false;
  return true;
}

function accessRow(w: CWorld, convId: string, viewer: string) {
  const c = w.conversations[convId];
  if (!c || !member(w, convId, viewer)) return null;
  const other = c.kind === 'dm' ? otherOf(c, viewer) : null;
  const isMeetup = c.kind === 'meetup';
  return {
    id: c.id,
    kind: c.kind,
    last_message_id: c.last_message_id === null ? null : String(c.last_message_id),
    last_read_message_id: member(w, convId, viewer)?.last_read === null ? null : String(member(w, convId, viewer)?.last_read),
    group_id: c.group_id,
    group_active: c.kind === 'group' ? (c.group_id === w.group.id ? w.group.is_active : true) : null,
    group_slug: c.kind === 'group' ? w.group.slug : null,
    group_name: c.kind === 'group' ? w.group.name : null,
    meetup_id: c.meetup_id,
    meetup_slug: isMeetup ? w.meetup.slug : null,
    meetup_title: isMeetup ? w.meetup.title : null,
    meetup_starts_at: isMeetup ? new Date('2026-12-05T08:30:00Z') : null,
    meetup_status: isMeetup ? w.meetup.status : null,
    meetup_created_by: isMeetup ? w.meetup.created_by : null,
    my_group_role: roleOf(w, c, viewer),
    other_id: other,
    other_active: other ? (w.profiles[other]?.active ?? false) : null,
    is_friend: !!other && w.friendships.has(`${viewer}|${other}`),
    other_blocked: !!other && isBlocked(w, viewer, other),
  };
}

function summaryRowOf(w: CWorld, c: FConversation, m: FMember, viewer: string) {
  const access = accessRow(w, c.id, viewer)!;
  const other = access.other_id;
  const lm = c.last_message_id ? w.messages.find((x) => x.id === c.last_message_id) : undefined;
  const isMeetup = c.kind === 'meetup';
  return {
    ...access,
    ...(other ? summaryRow(other, w.profiles[other]?.name ?? '') : summaryRow(null as unknown as string, '', { user_id: null })),
    activity_at: c.last_message_at ?? c.created_at,
    activity_k: (c.last_message_at ?? c.created_at).toISOString().replace('Z', '000Z'),
    joined_at: m.joined_at,
    last_read_message_id: m.last_read === null ? null : String(m.last_read),
    last_read_at: m.last_read_at,
    muted_until: m.muted_until,
    is_muted: !!m.muted_until && m.muted_until.getTime() > Date.now(),
    group_image: null,
    group_member_count: 3,
    meetup_sport: isMeetup ? 'trail' : null,
    meetup_timezone: isMeetup ? 'Europe/Madrid' : null,
    meetup_image: null,
    meetup_group_id: isMeetup ? w.group.id : null,
    meetup_group_slug: isMeetup ? w.group.slug : null,
    meetup_group_name: isMeetup ? w.group.name : null,
    lm_id: lm ? String(lm.id) : null,
    lm_kind: lm?.kind ?? null,
    lm_sender_id: lm?.sender_id ?? null,
    lm_sender_name: lm?.sender_id ? w.profiles[lm.sender_id]?.name : null,
    lm_sender_active: lm?.sender_id ? w.profiles[lm.sender_id]?.active : null,
    lm_body: lm?.body ? lm.body.slice(0, 140) : null,
    lm_has_image: lm ? !!lm.image_path_base : null,
    lm_system_code: lm?.system_code ?? null,
    lm_subject_name: lm?.subject_id ? w.profiles[lm.subject_id]?.name : null,
    lm_deleted: lm ? !!lm.deleted_at : null,
    lm_hidden: lm ? isBlocked(w, viewer, lm.sender_id) || isBlocked(w, viewer, lm.subject_id) : null,
    lm_created_at: lm?.created_at ?? null,
    unread_count: unread(w, c, m, viewer),
  };
}

function messageRow(w: CWorld, x: FMessage, viewer: string) {
  const sender = x.sender_id ? w.profiles[x.sender_id] : undefined;
  const subject = x.subject_id ? w.profiles[x.subject_id] : undefined;
  const r = x.reply_to_id ? w.messages.find((m) => m.id === x.reply_to_id) : undefined;
  const byEmoji = new Map<string, { emoji: string; count: number; reactedByMe: boolean }>();
  for (const re of w.reactions.filter((y) => y.message_id === x.id)) {
    const e = byEmoji.get(re.emoji) ?? { emoji: re.emoji, count: 0, reactedByMe: false };
    e.count += 1;
    if (re.user_id === viewer) e.reactedByMe = true;
    byEmoji.set(re.emoji, e);
  }
  return {
    id: String(x.id),
    conversation_id: x.conversation_id,
    kind: x.kind,
    sender_id: x.sender_id,
    body: x.body,
    image_path_base: x.image_path_base,
    system_code: x.system_code,
    subject_id: x.subject_id,
    data: x.data,
    edited_at: x.edited_at,
    deleted_at: x.deleted_at,
    created_at: x.created_at,
    sender_name: sender?.name ?? null,
    sender_avatar: null,
    sender_active: sender?.active ?? false,
    subject_name: subject?.name ?? null,
    subject_avatar: null,
    subject_active: subject?.active ?? false,
    hidden: isBlocked(w, viewer, x.sender_id) || isBlocked(w, viewer, x.subject_id),
    reply_id: r ? String(r.id) : null,
    reply_body: r?.body ?? null,
    reply_has_image: r ? !!r.image_path_base : null,
    reply_deleted: r ? !!r.deleted_at : null,
    reply_sender_id: r?.sender_id ?? null,
    reply_sender_name: r?.sender_id ? w.profiles[r.sender_id]?.name : null,
    reply_sender_avatar: null,
    reply_sender_active: r?.sender_id ? (w.profiles[r.sender_id]?.active ?? false) : false,
    reply_hidden: r ? isBlocked(w, viewer, r.sender_id) : null,
    reactions: [...byEmoji.values()],
  };
}

const tagOf = (sql: string) => /\/\* chat:([a-z-]+) \*\//.exec(sql)?.[1] ?? null;

/** Answers every statement of lib/chat*.ts (and the auth / notify ones). */
export function chatHandler(w: CWorld) {
  return (sql: string, params: unknown[]): FakeResult | undefined => {
    const p = params as string[];
    switch (tagOf(sql)) {
      case 'access': {
        const row = accessRow(w, p[0], p[1]);
        return { rows: row ? [row] : [] };
      }
      case 'detail':
      case 'list': {
        const viewer = p[0];
        const rows = w.members
          .filter((m) => m.user_id === viewer && !m.left_at)
          .map((m) => ({ m, c: w.conversations[m.conversation_id] }))
          .filter(({ c }) => visible(w, c, viewer))
          .filter(({ c }) => (tagOf(sql) === 'detail' ? c.id === p[1] : c.kind !== 'dm' || c.last_message_id !== null))
          .filter(({ c }) => !(tagOf(sql) === 'list' && sql.includes('c.kind = $3')) || c.kind === p[2])
          .map(({ m, c }) => summaryRowOf(w, c, m, viewer))
          .sort((a, b) => b.activity_at.getTime() - a.activity_at.getTime());
        return { rows: tagOf(sql) === 'list' ? rows.slice(0, Number(params[1])) : rows };
      }
      case 'unread': {
        const viewer = p[0];
        const counts = w.members
          .filter((m) => m.user_id === viewer && !m.left_at && !(m.muted_until && m.muted_until.getTime() > Date.now()))
          .map((m) => ({ m, c: w.conversations[m.conversation_id] }))
          .filter(({ c }) => visible(w, c, viewer))
          .map(({ m, c }) => unread(w, c, m, viewer));
        return { rows: [{ conversations: counts.filter((n) => n > 0).length, messages: counts.reduce((a, b) => a + b, 0) }] };
      }
      case 'dm-blocked':
        return { rows: isBlocked(w, p[0], p[1]) ? [{}] : [] };
      case 'dm-create': {
        const existing = Object.values(w.conversations).find((c) => c.kind === 'dm' && c.low === p[0] && c.high === p[1]);
        if (existing) return { rows: [] };
        const id = `d0000000-0000-4000-8000-${String(Object.keys(w.conversations).length).padStart(12, '0')}`;
        w.conversations[id] = { id, kind: 'dm', group_id: null, meetup_id: null, low: p[0], high: p[1], last_message_id: null, last_message_at: null, created_at: new Date(w.clock++) };
        return { rows: [{ id }] };
      }
      case 'dm-find': {
        const existing = Object.values(w.conversations).find((c) => c.kind === 'dm' && c.low === p[0] && c.high === p[1]);
        return { rows: existing ? [{ id: existing.id }] : [] };
      }
      case 'dm-members': {
        for (const user_id of params[1] as string[]) {
          const m = w.members.find((x) => x.conversation_id === p[0] && x.user_id === user_id);
          if (m) m.left_at = null;
          else w.members.push({ conversation_id: p[0], user_id, left_at: null, last_read: null, last_read_at: null, muted_until: null, joined_at: new Date(w.clock++) });
        }
        return { rowCount: 2 };
      }
      case 'read': {
        const m = member(w, p[0], p[1]);
        const target = Number(p[2]);
        if (!m || !w.messages.some((x) => x.id === target && x.conversation_id === p[0])) return { rows: [] };
        m.last_read = Math.max(m.last_read ?? 0, target);
        m.last_read_at = new Date();
        const last = w.conversations[p[0]].last_message_id ?? 0;
        return { rows: [{ last_read_message_id: String(m.last_read), caught_up: m.last_read >= last }] };
      }
      case 'read-notifications': {
        let n = 0;
        for (const x of w.conversationNotifications) {
          if (x.user_id === p[0] && x.related_id === p[1] && !x.is_read) {
            x.is_read = true;
            n += 1;
          }
        }
        return { rowCount: n };
      }
      case 'mute': {
        const m = member(w, p[0], p[1]);
        if (!m) return { rows: [] };
        m.muted_until = p[2] ? new Date(p[2]) : null;
        return { rows: [{ muted_until: m.muted_until, is_muted: !!m.muted_until && m.muted_until.getTime() > Date.now() }] };
      }
      case 'messages': {
        const viewer = p[0];
        let list = w.messages.filter((x) => x.conversation_id === p[1]);
        const asc = sql.includes('ORDER BY msg.id ASC');
        if (sql.includes('msg.id > $4')) list = list.filter((x) => x.id > Number(p[3]));
        if (sql.includes('msg.id < $4')) list = list.filter((x) => x.id < Number(p[3]));
        list = [...list].sort((a, b) => (asc ? a.id - b.id : b.id - a.id)).slice(0, Number(params[2]));
        return { rows: list.map((x) => messageRow(w, x, viewer)) };
      }
      case 'message': {
        const x = w.messages.find((m) => m.id === Number(p[1]));
        return { rows: x ? [messageRow(w, x, p[0])] : [] };
      }
      case 'rate-limit': {
        const since = Date.now() - Number(params[1]) * 1000;
        const recent = w.messages.filter((x) => x.sender_id === p[0] && x.created_at.getTime() > since).length;
        const n = Math.min(Number(params[2]), recent + (w.recentExtra[p[0]] ?? 0));
        return { rows: [{ n, retry_after: 7 }] };
      }
      case 'reply-target': {
        const r = w.messages.find((x) => x.id === Number(p[0]));
        const ok = r && r.conversation_id === p[1] && r.kind === 'user' && !r.deleted_at && !isBlocked(w, p[2], r.sender_id);
        return { rows: ok ? [{}] : [] };
      }
      case 'insert': {
        const now = new Date();
        const message: FMessage = {
          id: w.nextId++,
          conversation_id: p[0],
          sender_id: p[1],
          kind: 'user',
          body: p[2] ?? null,
          image_path_base: p[3] ?? null,
          reply_to_id: p[4] ? Number(p[4]) : null,
          system_code: null,
          subject_id: null,
          data: {},
          edited_at: null,
          deleted_at: null,
          deleted_by: null,
          created_at: now,
        };
        w.messages.push(message);
        return { rows: [{ id: String(message.id), created_at: now }] };
      }
      case 'bump': {
        const c = w.conversations[p[0]];
        c.last_message_id = Number(p[1]);
        c.last_message_at = params[2] as Date;
        return { rowCount: 1 };
      }
      case 'own-watermark': {
        const m = member(w, p[0], p[1]);
        if (m) m.last_read = Math.max(m.last_read ?? 0, Number(p[2]));
        return { rowCount: m ? 1 : 0 };
      }
      case 'publish':
        for (const payload of params[1] as string[]) w.published.push(JSON.parse(payload) as DbEvent);
        return { rows: [] };
      case 'recipients': {
        const now = Date.now();
        return {
          rows: w.members
            .filter(
              (m) =>
                m.conversation_id === p[0] &&
                !m.left_at &&
                m.user_id !== p[1] &&
                !(m.muted_until && m.muted_until.getTime() > now) &&
                (m.last_read ?? 0) < Number(p[2])
            )
            .map((m) => ({ user_id: m.user_id })),
        };
      }
      case 'target': {
        const x = w.messages.find((m) => m.id === Number(p[0]) && m.conversation_id === p[1]);
        return {
          rows: x
            ? [
                {
                  sender_id: x.sender_id,
                  kind: x.kind,
                  deleted_at: x.deleted_at,
                  created_at: x.created_at,
                  image_path_base: x.image_path_base,
                  hidden: isBlocked(w, p[2], x.sender_id) || isBlocked(w, p[2], x.subject_id),
                },
              ]
            : [],
        };
      }
      case 'edit': {
        const x = w.messages.find((m) => m.id === Number(p[0]))!;
        x.body = p[1];
        x.edited_at = new Date();
        return { rowCount: 1 };
      }
      case 'delete': {
        const x = w.messages.find((m) => m.id === Number(p[0]))!;
        x.body = null;
        x.image_path_base = null;
        x.deleted_at = new Date();
        x.deleted_by = p[1];
        return { rowCount: 1 };
      }
      case 'delete-reactions':
        w.reactions = w.reactions.filter((r) => r.message_id !== Number(p[0]));
        return { rowCount: 0 };
      case 'react': {
        const exists = w.reactions.some((r) => r.message_id === Number(p[0]) && r.user_id === p[1] && r.emoji === p[2]);
        if (exists) return { rowCount: 0 };
        w.reactions.push({ message_id: Number(p[0]), user_id: p[1], emoji: p[2], created_at: new Date(w.clock++) });
        return { rowCount: 1 };
      }
      case 'unreact': {
        const before = w.reactions.length;
        w.reactions = w.reactions.filter((r) => !(r.message_id === Number(p[0]) && r.user_id === p[1] && r.emoji === p[2]));
        return { rowCount: before - w.reactions.length };
      }
      case 'reactions': {
        const byEmoji = new Map<string, { emoji: string; count: number; mine: boolean }>();
        for (const r of w.reactions.filter((y) => y.message_id === Number(p[0]))) {
          const e = byEmoji.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
          e.count += 1;
          if (r.user_id === p[1]) e.mine = true;
          byEmoji.set(r.emoji, e);
        }
        return { rows: [...byEmoji.values()] };
      }
      default:
        break;
    }
    // withAuth, getProfileStates, areFriends, notify()
    if (sql.startsWith('SELECT is_active FROM profiles')) return { rows: [] };
    if (sql.includes('FROM profiles WHERE user_id = ANY')) {
      const ids = params[0] as string[];
      return { rows: ids.filter((id) => id in w.profiles).map((id) => ({ user_id: id, is_active: w.profiles[id].active })) };
    }
    if (sql.startsWith('SELECT 1 FROM friendships')) return { rows: w.friendships.has(`${p[0]}|${p[1]}`) ? [{}] : [] };
    if (sql.includes('WITH recipients AS')) {
      w.notifyCalls.push(params);
      const actor = params[2] as string | null;
      return {
        rows: (params[0] as string[])
          .filter((id) => id !== actor && !isBlocked(w, id, actor))
          .map((id, i) => ({ id: `n${i}`, user_id: id, collapsed: false })),
      };
    }
    return undefined;
  };
}
