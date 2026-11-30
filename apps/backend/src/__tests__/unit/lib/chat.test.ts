import { describe, expect, it, vi } from 'vitest';
import {
  codePointLength,
  isReactionEmoji,
  maxMessageId,
  MESSAGE_MAX_LENGTH,
  parseMessageBody,
  parseMessageId,
  REACTION_EMOJIS,
} from '@rutamigo/config';
import { postMeetupSystemMessage, syncGroupChatMembers, syncMeetupChatMembers } from '@/lib/chat-membership';
import { dmPair, permissionsOf } from '@/lib/chat';
import { BACKFILL_SQL } from '../../../../migrations/1801100000000_chat.mjs';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const GROUP = '66666666-6666-4666-8666-666666666666';
const MEETUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CONV = 'c0000000-0000-4000-8000-0000000000c1';
const MCONV = 'e0000000-0000-4000-8000-0000000000e1';
const ANA = '11111111-1111-4111-8111-111111111111';
const BEA = '22222222-2222-4222-8222-222222222222';

/** A transaction client answering by tag. */
function fakeClient(answers: Record<string, unknown[]>) {
  const calls: [string, unknown[]][] = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push([sql, params]);
      const tag = /\/\* chat:([a-z-]+) \*\//.exec(sql)?.[1] ?? '';
      const rows = answers[tag] ?? [];
      return { rows, rowCount: rows.length } as never;
    }),
  };
  const tags = () => calls.map(([sql]) => /\/\* chat:([a-z-]+) \*\//.exec(sql)?.[1]);
  const published = () =>
    calls
      .filter(([sql]) => sql.includes('chat:publish'))
      .flatMap(([, params]) => (params[1] as string[]).map((p) => JSON.parse(p)));
  return { client, calls, tags, published };
}

describe('syncGroupChatMembers', () => {
  it('ensures the conversation, reconciles the group chat and the meetup chats, posts joined/left and publishes', async () => {
    const db = fakeClient({
      'sync-group': [
        { conversation_id: CONV, user_id: ANA, action: 'added' },
        { conversation_id: CONV, user_id: BEA, action: 'removed' },
      ],
      'sync-group-meetups': [{ conversation_id: MCONV, user_id: BEA, action: 'removed' }],
      'system-messages': [
        { id: '10', conversation_id: CONV },
        { id: '11', conversation_id: CONV },
      ],
    });
    const changes = await syncGroupChatMembers(db.client, GROUP, [ANA, BEA, ANA, null]);
    expect(db.tags()).toEqual(['ensure-group', 'sync-group', 'sync-group-meetups', 'system-messages', 'publish']);
    // Values only as parameters, deduplicated.
    expect(db.calls[1][1]).toEqual([GROUP, [ANA, BEA]]);
    expect(db.calls[2][1]).toEqual([GROUP, [ANA, BEA]]);
    const [, systemParams] = db.calls[3];
    expect(systemParams).toEqual([[CONV, CONV], ['member_joined', 'member_left'], [ANA, BEA], ['{}', '{}']]);
    expect(db.published()).toEqual([
      { kind: 'membership', userId: ANA, scope: 'conversation', id: CONV, action: 'added' },
      { kind: 'membership', userId: BEA, scope: 'conversation', id: CONV, action: 'removed' },
      { kind: 'membership', userId: BEA, scope: 'conversation', id: MCONV, action: 'removed' },
      { kind: 'message', conversationId: CONV, messageId: '10', action: 'new' },
      { kind: 'message', conversationId: CONV, messageId: '11', action: 'new' },
    ]);
    expect(changes).toHaveLength(3);
  });

  it('locks the group conversation, rejoins via ON CONFLICT and keeps rows on leave (left_at)', async () => {
    const db = fakeClient({});
    await syncGroupChatMembers(db.client, GROUP, [ANA]);
    const sync = db.calls.find(([sql]) => sql.includes('chat:sync-group */'))![0];
    expect(sync).toContain('FOR UPDATE');
    expect(sync).toContain('ON CONFLICT (conversation_id, user_id) DO UPDATE');
    expect(sync).toContain('SET left_at = NOW()');
    expect(sync).not.toContain('DELETE');
    // Nothing changed: no system message, no events.
    expect(db.tags()).toEqual(['ensure-group', 'sync-group', 'sync-group-meetups']);
  });

  it('does nothing without people', async () => {
    const db = fakeClient({});
    expect(await syncGroupChatMembers(db.client, GROUP, [null, undefined])).toEqual([]);
    expect(db.calls).toHaveLength(0);
  });
});

describe('syncMeetupChatMembers / postMeetupSystemMessage', () => {
  it('creation ensures the conversations and syncs everyone; RSVP syncs one person; no system messages', async () => {
    const db = fakeClient({ 'sync-meetups': [{ conversation_id: MCONV, user_id: ANA, action: 'removed' }] });
    await syncMeetupChatMembers(db.client, [MEETUP], null, { create: true });
    expect(db.tags()).toEqual(['ensure-meetups', 'sync-meetups', 'publish']);
    expect(db.calls[1][1]).toEqual([[MEETUP], null]);
    await syncMeetupChatMembers(db.client, [MEETUP], [ANA]);
    expect(db.calls.at(-2)![1]).toEqual([[MEETUP], [ANA]]);
    expect(db.published().at(-1)).toEqual({ kind: 'membership', userId: ANA, scope: 'conversation', id: MCONV, action: 'removed' });
    expect(db.tags()).not.toContain('system-messages');
  });

  it('waitlisted people are members: the desired set is every participant whatever the status', async () => {
    const db = fakeClient({});
    await syncMeetupChatMembers(db.client, [MEETUP], [ANA]);
    const sql = db.calls.find(([s]) => s.includes('chat:sync-meetups'))![0];
    expect(sql).toContain('SELECT mp.user_id FROM meetup_participants mp WHERE mp.meetup_id = mt.id');
    expect(sql).not.toMatch(/mp\.status/);
    expect(sql).toContain("gm.role IN ('owner', 'admin')");
  });

  it('no meetups → no statements', async () => {
    const db = fakeClient({});
    await syncMeetupChatMembers(db.client, []);
    await postMeetupSystemMessage(db.client, [], 'meetup_cancelled');
    expect(db.calls).toHaveLength(0);
  });

  it('meetup_cancelled locks the conversations first, then posts and publishes', async () => {
    const db = fakeClient({
      'lock-meetup-conversations': [{ id: MCONV }],
      'system-messages': [{ id: '7', conversation_id: MCONV }],
    });
    await postMeetupSystemMessage(db.client, [MEETUP], 'meetup_cancelled', { reason: 'Lluvia' });
    expect(db.tags()).toEqual(['lock-meetup-conversations', 'system-messages', 'publish']);
    expect(db.calls[0][0]).toContain('FOR UPDATE');
    expect(db.calls[1][1]).toEqual([[MCONV], ['meetup_cancelled'], [null], ['{"reason":"Lluvia"}']]);
    expect(db.published()).toEqual([{ kind: 'message', conversationId: MCONV, messageId: '7', action: 'new' }]);
  });
});

describe('migration 1801100000000_chat backfill', () => {
  it('is idempotent: every statement inserts with ON CONFLICT DO NOTHING', () => {
    expect(BACKFILL_SQL).toHaveLength(4);
    for (const sql of BACKFILL_SQL) expect(sql).toMatch(/ON CONFLICT \([a-z_, ]+\) DO NOTHING$/);
    expect(BACKFILL_SQL[1]).toContain("gm.status = 'active'");
    expect(BACKFILL_SQL[3]).toContain("m.status IN ('scheduled', 'in_progress')");
  });
});

describe('permissions', () => {
  const base = { other_active: true, is_friend: true, meetup_status: null, meetup_created_by: null, my_group_role: null } as const;
  it('DM: friends and active; otherwise read-only without revealing blocks', () => {
    expect(permissionsOf(ANA, { ...base, kind: 'dm' })).toEqual({ canWrite: true, reason: null, canModerate: false });
    expect(permissionsOf(ANA, { ...base, kind: 'dm', is_friend: false })).toMatchObject({ canWrite: false, reason: 'not_friends' });
    expect(permissionsOf(ANA, { ...base, kind: 'dm', other_active: false })).toMatchObject({ reason: 'user_not_available' });
  });
  it('group: managers moderate; meetup: organiser or group managers moderate, cancelled is read-only', () => {
    expect(permissionsOf(ANA, { ...base, kind: 'group', my_group_role: 'admin' })).toEqual({ canWrite: true, reason: null, canModerate: true });
    expect(permissionsOf(ANA, { ...base, kind: 'group', my_group_role: 'member' }).canModerate).toBe(false);
    expect(permissionsOf(ANA, { ...base, kind: 'meetup', meetup_status: 'scheduled', meetup_created_by: ANA }).canModerate).toBe(true);
    expect(permissionsOf(ANA, { ...base, kind: 'meetup', meetup_status: 'cancelled', meetup_created_by: BEA })).toEqual({
      canWrite: false,
      reason: 'meetup_cancelled',
      canModerate: false,
    });
  });
  it('dmPair orders the ids like Postgres', () => {
    expect(dmPair(BEA, ANA.toUpperCase())).toEqual([ANA, BEA]);
  });
});

describe('config helpers', () => {
  it('parseMessageBody trims, normalises newlines, strips control characters and counts code points', () => {
    expect(parseMessageBody('  hola\r\nqué tal \u0007 ')).toEqual({ ok: true, value: 'hola\nqué tal' });
    expect(parseMessageBody('')).toEqual({ ok: false, field: 'body', code: 'required' });
    expect(parseMessageBody(undefined)).toEqual({ ok: false, field: 'body', code: 'required' });
    expect(parseMessageBody(['x'])).toEqual({ ok: false, field: 'body', code: 'invalid' });
    expect(parseMessageBody('', { allowEmpty: true })).toEqual({ ok: true, value: '' });
    expect(parseMessageBody('a'.repeat(MESSAGE_MAX_LENGTH)).ok).toBe(true);
    expect(parseMessageBody('a'.repeat(MESSAGE_MAX_LENGTH + 1))).toMatchObject({ code: 'too_long' });
    expect(codePointLength('🏃🏃')).toBe(2);
  });
  it('parseMessageId accepts positive bigints only', () => {
    expect(parseMessageId('42')).toBe('42');
    expect(parseMessageId(42)).toBe('42');
    expect(parseMessageId('9223372036854775807')).toBe('9223372036854775807');
    for (const bad of ['0', '-1', '01', '1.5', '9223372036854775808', 'x', '', null, 1.5]) expect(parseMessageId(bad)).toBeNull();
    expect(maxMessageId('9', '10')).toBe('10');
    expect(maxMessageId(null, '3')).toBe('3');
  });
  it('reactions come from a short whitelist', () => {
    expect(REACTION_EMOJIS.length).toBeLessThanOrEqual(10);
    expect(isReactionEmoji('👍')).toBe(true);
    expect(isReactionEmoji('👍🏽')).toBe(false);
    expect(isReactionEmoji('<script>')).toBe(false);
  });
});
