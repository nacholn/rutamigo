import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_RATE_LIMIT, MESSAGE_MAX_LENGTH, REACTION_EMOJIS, type ChatMessage, type ConversationDetail } from '@rutamigo/config';
import { query, withTransaction } from '@/lib/db';
import type { AuthenticatedRequest } from '@/lib/middleware/withAuth';
import { GET as LIST } from '@/app/api/private/conversations/route';
import { POST as OPEN_DM } from '@/app/api/private/conversations/dm/route';
import { GET as DETAIL, PATCH as MUTE } from '@/app/api/private/conversations/[id]/route';
import { GET as MESSAGES, POST as SEND } from '@/app/api/private/conversations/[id]/messages/route';
import { DELETE as DELETE_MESSAGE, PATCH as EDIT } from '@/app/api/private/conversations/[id]/messages/[messageId]/route';
import { DELETE as UNREACT, PUT as REACT } from '@/app/api/private/conversations/[id]/messages/[messageId]/reactions/route';
import { POST as READ } from '@/app/api/private/conversations/[id]/read/route';
import { POST as UPLOAD } from '@/app/api/private/conversations/[id]/images/route';
import { GET as UNREAD } from '@/app/api/private/chat/unread-count/route';
import { CHAT_UNREAD_SQL } from '@/lib/chat';
import { encodeCursor } from '@/lib/pagination';
import { authHeaders, fakeDb, makeRequest, noParams, OTHER_USER_ID, routeParams, THIRD_USER_ID, USER_ID } from '../../helpers';
import {
  addMessage,
  chatHandler,
  DM_ID,
  FOURTH_USER_ID,
  friends,
  GROUP_CONV_ID,
  MEETUP_CONV_ID,
  member,
  newChatWorld,
  OTHER_CONV_ID,
  type CWorld,
} from '../../chat-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({ auth: { getUser } }) }));

const files = vi.hoisted(() => ({ process: vi.fn(), quiet: vi.fn() }));
vi.mock('@/lib/local-images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-images')>()),
  processAndSaveImage: files.process,
  deleteLocalImagesQuietly: files.quiet,
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

let w: CWorld;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const tagged = (tag: string) => allCalls().filter(([sql]) => String(sql).includes(`/* chat:${tag} */`));

const as = (userId: string) => getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
const req = (url: string, method = 'GET', body?: unknown) => makeRequest(url, { method, body, headers: authHeaders });
const conv = (id: string, extra: Record<string, string> = {}) => routeParams({ id, ...extra });

async function json<T = unknown>(res: Response): Promise<{ status: number; body: { success: boolean; data: T; error?: string; details?: Record<string, unknown> } }> {
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  as(USER_ID);
  w = newChatWorld();
  const handler = chatHandler(w);
  mockedQuery.mockImplementation(fakeDb(handler));
  client.query.mockImplementation(fakeDb(handler));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
  files.process.mockImplementation(async (_buffer: Buffer, folder: string, entity: string) => `${folder}/${entity}/t1-0123456789abcdef`);
  files.quiet.mockResolvedValue(undefined);
});

describe('auth and validation', () => {
  it('answers 401 without a token and never touches the chat tables', async () => {
    const anon = (method = 'GET') => makeRequest('/x', { method, headers: { 'content-type': 'application/json' } });
    expect((await LIST(anon(), noParams)).status).toBe(401);
    expect((await DETAIL(anon(), conv(DM_ID))).status).toBe(401);
    expect((await SEND(anon('POST'), conv(DM_ID))).status).toBe(401);
    expect((await UNREAD(anon(), noParams)).status).toBe(401);
    expect(allCalls().some(([sql]) => String(sql).includes('/* chat:'))).toBe(false);
  });

  it('400 on bad ids, kind, cursor and page params', async () => {
    expect((await DETAIL(req('/x'), conv('nope'))).status).toBe(400);
    expect((await json(await LIST(req('/x?kind=chat'), noParams))).body.details).toEqual({ field: 'kind', code: 'invalid' });
    expect((await json(await LIST(req('/x?cursor=garbage'), noParams))).body.details).toEqual({ field: 'cursor' });
    expect((await json(await MESSAGES(req('/x?before=abc'), conv(DM_ID)))).body.details).toMatchObject({ field: 'before' });
    expect((await json(await MESSAGES(req('/x?before=1&after=2'), conv(DM_ID)))).body.details).toMatchObject({ field: 'after' });
    expect((await EDIT(req('/x', 'PATCH', { body: 'x' }), conv(DM_ID, { messageId: '0' }))).status).toBe(400);
  });
});

describe('direct messages: friends only, never with a block', () => {
  it('opens (201) and reopens (200) the DM with a friend', async () => {
    friends(w, USER_ID, THIRD_USER_ID);
    const first = await json<ConversationDetail>(await OPEN_DM(req('/x', 'POST', { userId: THIRD_USER_ID }), noParams));
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ kind: 'dm', otherUser: { userId: THIRD_USER_ID }, permissions: { canWrite: true } });
    const again = await json<ConversationDetail>(await OPEN_DM(req('/x', 'POST', { userId: THIRD_USER_ID }), noParams));
    expect(again.status).toBe(200);
    expect(again.body.data.id).toBe(first.body.data.id);
    // Low / high order is stable whoever opens it.
    const [create] = tagged('dm-create');
    expect(create[1]).toEqual([USER_ID, THIRD_USER_ID].sort());
  });

  it('not friends → 403 not_friends; blocked either way, inactive or missing → 404 user_not_available; self → 400', async () => {
    expect((await json(await OPEN_DM(req('/x', 'POST', { userId: THIRD_USER_ID }), noParams))).body.details).toEqual({
      reason: 'not_friends',
    });
    friends(w, USER_ID, THIRD_USER_ID);
    w.blocks.add(`${THIRD_USER_ID}|${USER_ID}`);
    const blockedMe = await json(await OPEN_DM(req('/x', 'POST', { userId: THIRD_USER_ID }), noParams));
    expect(blockedMe.status).toBe(404);
    expect(blockedMe.body.details).toEqual({ reason: 'user_not_available' });
    w.blocks.clear();
    w.blocks.add(`${USER_ID}|${THIRD_USER_ID}`);
    expect((await OPEN_DM(req('/x', 'POST', { userId: THIRD_USER_ID }), noParams)).status).toBe(404);
    w.profiles[FOURTH_USER_ID].active = false;
    expect((await OPEN_DM(req('/x', 'POST', { userId: FOURTH_USER_ID }), noParams)).status).toBe(404);
    const self = await json(await OPEN_DM(req('/x', 'POST', { userId: USER_ID }), noParams));
    expect(self.status).toBe(400);
    expect(self.body.details).toEqual({ field: 'userId', code: 'self' });
    expect((await OPEN_DM(req('/x', 'POST', { userId: 'x' }), noParams)).status).toBe(400);
    expect(tagged('dm-create')).toHaveLength(0);
  });

  it('after unfriending the DM is read-only: history readable, no new messages', async () => {
    addMessage(w, DM_ID, OTHER_USER_ID, 'Hola!');
    w.friendships.clear();
    const detail = await json<ConversationDetail>(await DETAIL(req('/x'), conv(DM_ID)));
    expect(detail.body.data.permissions).toEqual({ canWrite: false, reason: 'not_friends', canModerate: false });
    const history = await json<{ items: ChatMessage[] }>(await MESSAGES(req('/x'), conv(DM_ID)));
    expect(history.status).toBe(200);
    expect(history.body.data.items.map((m) => m.body)).toEqual(['Hola!']);
    const send = await json(await SEND(req('/x', 'POST', { body: 'Sigues ahí?' }), conv(DM_ID)));
    expect(send.status).toBe(403);
    expect(send.body.details).toEqual({ reason: 'not_friends' });
    expect(tagged('insert')).toHaveLength(0);
  });

  it('the other account inactive → read-only user_not_available', async () => {
    w.profiles[OTHER_USER_ID].active = false;
    const send = await json(await SEND(req('/x', 'POST', { body: 'Hola' }), conv(DM_ID)));
    expect(send.body.details).toEqual({ reason: 'user_not_available' });
  });

  it('a block either way hides the DM entirely (404, not listed, not counted)', async () => {
    addMessage(w, DM_ID, OTHER_USER_ID, 'Hola!');
    w.blocks.add(`${OTHER_USER_ID}|${USER_ID}`);
    expect((await DETAIL(req('/x'), conv(DM_ID))).status).toBe(404);
    expect((await MESSAGES(req('/x'), conv(DM_ID))).status).toBe(404);
    expect((await SEND(req('/x', 'POST', { body: 'x' }), conv(DM_ID))).status).toBe(404);
    const list = await json<{ items: { id: string }[] }>(await LIST(req('/x'), noParams));
    expect(list.body.data.items.map((c) => c.id)).not.toContain(DM_ID);
    expect((await json(await UNREAD(req('/x'), noParams))).body.data).toEqual({ conversations: 0, messages: 0 });
  });
});

describe('GET /conversations', () => {
  it('is ONE query with previews, unread counts from the watermark and the right summaries', async () => {
    const m1 = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'Quedada el sábado');
    addMessage(w, GROUP_CONV_ID, THIRD_USER_ID, 'Me apunto');
    addMessage(w, DM_ID, OTHER_USER_ID, 'Hola Ana');
    member(w, GROUP_CONV_ID, USER_ID)!.last_read = m1.id;

    const res = await json<{ items: { id: string; kind: string; unreadCount: number; lastMessage: { body: string } | null }[] }>(
      await LIST(req('/x'), noParams)
    );
    expect(res.status).toBe(200);
    expect(tagged('list')).toHaveLength(1);
    // Only the list statement touches chat tables (no N+1).
    expect(allCalls().filter(([sql]) => String(sql).includes('/* chat:'))).toHaveLength(1);
    const byId = Object.fromEntries(res.body.data.items.map((c) => [c.id, c]));
    expect(byId[GROUP_CONV_ID]).toMatchObject({ kind: 'group', unreadCount: 1, lastMessage: { body: 'Me apunto' } });
    expect(byId[DM_ID]).toMatchObject({ kind: 'dm', unreadCount: 1, otherUser: { userId: OTHER_USER_ID } });
    expect(byId[MEETUP_CONV_ID]).toMatchObject({ kind: 'meetup', unreadCount: 0, lastMessage: null, meetup: { title: 'Tirada larga' } });
    // Most recent first.
    expect(res.body.data.items[0].id).toBe(DM_ID);
  });

  it('hides the preview of a message from someone blocked (and does not count it)', async () => {
    addMessage(w, GROUP_CONV_ID, THIRD_USER_ID, 'Secreto');
    w.blocks.add(`${USER_ID}|${THIRD_USER_ID}`);
    const res = await json<{ items: { id: string; unreadCount: number; lastMessage: Record<string, unknown> }[] }>(
      await LIST(req('/x'), noParams)
    );
    const group = res.body.data.items.find((c) => c.id === GROUP_CONV_ID)!;
    expect(group.lastMessage).toMatchObject({ hidden: true, body: null, senderId: null, senderName: null });
    expect(group.unreadCount).toBe(0);
  });

  it('leaves out empty DMs, filters by kind and pages with a keyset cursor', async () => {
    const all = await json<{ items: { id: string }[] }>(await LIST(req('/x'), noParams));
    expect(all.body.data.items.map((c) => c.id)).not.toContain(DM_ID);
    await LIST(req('/x?kind=meetup&limit=1'), noParams);
    const [sql, params] = tagged('list').at(-1)!;
    expect(sql).toContain('c.kind = $3');
    expect(params.slice(0, 3)).toEqual([USER_ID, 2, 'meetup']);
    const cursor = encodeCursor({ k: '2026-11-28T09:00:00.000000Z', id: GROUP_CONV_ID });
    await LIST(req(`/x?cursor=${cursor}`), noParams);
    const [cursorSql, cursorParams] = tagged('list').at(-1)!;
    expect(cursorSql).toContain('(COALESCE(c.last_message_at, c.created_at), c.id) < ($3::timestamptz, $4::uuid)');
    expect(cursorParams).toEqual([USER_ID, 21, '2026-11-28T09:00:00.000000Z', GROUP_CONV_ID]);
  });

  it('a conversation I left (or of an inactive group) does not exist for me', async () => {
    member(w, MEETUP_CONV_ID, USER_ID)!.left_at = new Date();
    expect((await DETAIL(req('/x'), conv(MEETUP_CONV_ID))).status).toBe(404);
    w.group.is_active = false;
    expect((await DETAIL(req('/x'), conv(GROUP_CONV_ID))).status).toBe(404);
    expect((await DETAIL(req('/x'), conv(OTHER_CONV_ID))).status).toBe(404);
  });
});

describe('messages: keyset pages', () => {
  beforeEach(() => {
    for (let i = 1; i <= 5; i += 1) addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, `m${i}`);
  });

  it('initial page = newest, oldest → newest; before scrolls up; after catches up', async () => {
    const first = await json<{ items: ChatMessage[]; hasMore: boolean }>(await MESSAGES(req('/x?limit=2'), conv(GROUP_CONV_ID)));
    expect(first.body.data.items.map((m) => m.body)).toEqual(['m4', 'm5']);
    expect(first.body.data.hasMore).toBe(true);
    const older = await json<{ items: ChatMessage[]; hasMore: boolean }>(
      await MESSAGES(req(`/x?limit=2&before=${first.body.data.items[0].id}`), conv(GROUP_CONV_ID))
    );
    expect(older.body.data.items.map((m) => m.body)).toEqual(['m2', 'm3']);
    const newer = await json<{ items: ChatMessage[]; hasMore: boolean }>(await MESSAGES(req('/x?after=3'), conv(GROUP_CONV_ID)));
    expect(newer.body.data.items.map((m) => m.body)).toEqual(['m4', 'm5']);
    expect(newer.body.data.hasMore).toBe(false);
    const [sql, params] = tagged('messages').at(-1)!;
    expect(sql).toContain('msg.id > $4::bigint');
    expect(sql).toContain('ORDER BY msg.id ASC');
    expect(params).toEqual([USER_ID, GROUP_CONV_ID, 31, '3']);
  });

  it('caps the limit at 50 and ids travel as strings', async () => {
    await MESSAGES(req('/x?limit=500'), conv(GROUP_CONV_ID));
    expect(tagged('messages').at(-1)![1][2]).toBe(51);
    const page = await json<{ items: ChatMessage[] }>(await MESSAGES(req('/x'), conv(GROUP_CONV_ID)));
    expect(typeof page.body.data.items[0].id).toBe('string');
  });

  it('messages from someone blocked come back hidden, without body or sender', async () => {
    addMessage(w, GROUP_CONV_ID, THIRD_USER_ID, 'No me ves');
    w.blocks.add(`${THIRD_USER_ID}|${USER_ID}`);
    const page = await json<{ items: ChatMessage[] }>(await MESSAGES(req('/x'), conv(GROUP_CONV_ID)));
    expect(page.body.data.items.at(-1)).toMatchObject({ hidden: true, body: null, sender: null, reactions: [] });
  });
});

describe('POST /conversations/:id/messages', () => {
  it('sends: trims, inserts with the conversation locked, bumps, moves my watermark, publishes and notifies once', async () => {
    member(w, GROUP_CONV_ID, THIRD_USER_ID)!.muted_until = new Date(Date.now() + 3_600_000);
    const res = await json<ChatMessage>(await SEND(req('/x', 'POST', { body: '  Salgo a las 8  ' }), conv(GROUP_CONV_ID)));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ body: 'Salgo a las 8', sender: { userId: USER_ID }, kind: 'user', hidden: false });

    expect(String(tagged('access')[0][0])).toContain('FOR UPDATE OF c');
    const [insertSql, insertParams] = tagged('insert')[0];
    expect(insertSql).not.toContain('Salgo');
    expect(insertParams).toEqual([GROUP_CONV_ID, USER_ID, 'Salgo a las 8', null, null]);
    expect(w.conversations[GROUP_CONV_ID].last_message_id).toBe(Number(res.body.data.id));
    expect(member(w, GROUP_CONV_ID, USER_ID)!.last_read).toBe(Number(res.body.data.id));
    expect(w.published).toEqual([{ kind: 'message', conversationId: GROUP_CONV_ID, messageId: res.body.data.id, action: 'new' }]);

    // ONE notify() for every recipient except me and the muted member.
    expect(w.notifyCalls).toHaveLength(1);
    const [userIds, type, actor, relatedType, relatedId, actionUrl, data] = w.notifyCalls[0] as [string[], ...unknown[]];
    expect(userIds).toEqual([OTHER_USER_ID]);
    expect(type).toBe('group_message');
    expect(actor).toBe(USER_ID);
    expect(relatedType).toBe('conversation');
    expect(relatedId).toBe(GROUP_CONV_ID);
    expect(actionUrl).toBe(`/private/chat/${GROUP_CONV_ID}`);
    expect(JSON.parse(data as string)).toEqual({
      conversationId: GROUP_CONV_ID,
      groupId: w.group.id,
      groupSlug: 'trail-vigo',
      groupName: 'Trail Vigo',
    });
    // Collapsible per conversation (collapse window > 0).
    expect((w.notifyCalls[0] as unknown[])[8]).toBeGreaterThan(0);
  });

  it('types per kind: message (dm), meetup_message (meetup)', async () => {
    await SEND(req('/x', 'POST', { body: 'Hola' }), conv(DM_ID));
    await SEND(req('/x', 'POST', { body: 'Llevo agua' }), conv(MEETUP_CONV_ID));
    expect(w.notifyCalls.map((c) => (c as unknown[])[1])).toEqual(['message', 'meetup_message']);
    expect(JSON.parse((w.notifyCalls[0] as unknown[])[6] as string)).toEqual({ conversationId: DM_ID });
    expect(JSON.parse((w.notifyCalls[1] as unknown[])[6] as string)).toMatchObject({
      conversationId: MEETUP_CONV_ID,
      meetupId: w.meetup.id,
      title: 'Tirada larga',
    });
  });

  it('400 per invalid body; length counted in characters', async () => {
    const send = async (body: unknown) => (await json(await SEND(req('/x', 'POST', body), conv(GROUP_CONV_ID)))).body.details;
    expect(await send({})).toEqual({ field: 'body', code: 'required' });
    expect(await send({ body: '   ' })).toEqual({ field: 'body', code: 'required' });
    expect(await send({ body: 42 })).toEqual({ field: 'body', code: 'invalid' });
    expect(await send({ body: 'x'.repeat(MESSAGE_MAX_LENGTH + 1) })).toEqual({ field: 'body', code: 'too_long' });
    expect(await send({ body: 'x', replyToId: 'abc' })).toMatchObject({ field: 'replyToId' });
    expect((await SEND(req('/x', 'POST', '{bad'), conv(GROUP_CONV_ID))).status).toBe(400);
    // 2000 emoji (4 UTF-16 units each) still fit.
    expect((await SEND(req('/x', 'POST', { body: '🏃'.repeat(MESSAGE_MAX_LENGTH) }), conv(GROUP_CONV_ID))).status).toBe(201);
  });

  it('a reply must be a visible message of the same conversation', async () => {
    const elsewhere = addMessage(w, OTHER_CONV_ID, OTHER_USER_ID, 'En otro grupo');
    const bad = await json(await SEND(req('/x', 'POST', { body: 'x', replyToId: String(elsewhere.id) }), conv(GROUP_CONV_ID)));
    expect(bad.status).toBe(400);
    expect(bad.body.details).toEqual({ field: 'replyToId', code: 'not_found' });
    const here = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'Aquí');
    const good = await json<ChatMessage>(await SEND(req('/x', 'POST', { body: 'Vale', replyToId: here.id }), conv(GROUP_CONV_ID)));
    expect(good.status).toBe(201);
    expect(good.body.data.replyTo).toMatchObject({ id: String(here.id), body: 'Aquí', hidden: false });
  });

  it('429 rate_limited with retryAfter past the limit', async () => {
    w.recentExtra[USER_ID] = CHAT_RATE_LIMIT.messages;
    const res = await json(await SEND(req('/x', 'POST', { body: 'spam' }), conv(GROUP_CONV_ID)));
    expect(res.status).toBe(429);
    expect(res.body.details).toEqual({ reason: 'rate_limited', retryAfter: 7 });
    expect(tagged('insert')).toHaveLength(0);
  });

  it('a cancelled meetup chat is read-only; not a member → 404', async () => {
    w.meetup.status = 'cancelled';
    const res = await json(await SEND(req('/x', 'POST', { body: 'x' }), conv(MEETUP_CONV_ID)));
    expect(res.status).toBe(403);
    expect(res.body.details).toEqual({ reason: 'meetup_cancelled' });
    expect((await SEND(req('/x', 'POST', { body: 'x' }), conv(OTHER_CONV_ID))).status).toBe(404);
  });
});

describe('edit and delete', () => {
  it('edits my own message within the window; not others, not after 15 minutes', async () => {
    const mine = addMessage(w, GROUP_CONV_ID, USER_ID, 'Salgo a las 8', { created_at: new Date() });
    const res = await json<ChatMessage>(await EDIT(req('/x', 'PATCH', { body: 'Salgo a las 9' }), conv(GROUP_CONV_ID, { messageId: String(mine.id) })));
    expect(res.status).toBe(200);
    expect(res.body.data.body).toBe('Salgo a las 9');
    expect(res.body.data.editedAt).not.toBeNull();
    expect(w.published.at(-1)).toEqual({ kind: 'message', conversationId: GROUP_CONV_ID, messageId: String(mine.id), action: 'edited' });

    const theirs = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'Suyo');
    expect((await json(await EDIT(req('/x', 'PATCH', { body: 'x' }), conv(GROUP_CONV_ID, { messageId: String(theirs.id) })))).body.details).toEqual({
      reason: 'not_message_author',
    });
    const old = addMessage(w, GROUP_CONV_ID, USER_ID, 'Viejo', { created_at: new Date(Date.now() - 16 * 60_000) });
    const late = await json(await EDIT(req('/x', 'PATCH', { body: 'x' }), conv(GROUP_CONV_ID, { messageId: String(old.id) })));
    expect(late.status).toBe(409);
    expect(late.body.details).toMatchObject({ reason: 'edit_window_closed' });
    expect((await EDIT(req('/x', 'PATCH', { body: '' }), conv(GROUP_CONV_ID, { messageId: String(mine.id) }))).status).toBe(400);
    expect((await EDIT(req('/x', 'PATCH', { body: 'x' }), conv(GROUP_CONV_ID, { messageId: '999' }))).status).toBe(404);
  });

  it('soft-deletes my own message (idempotent) and removes the photo after the commit', async () => {
    const mine = addMessage(w, GROUP_CONV_ID, USER_ID, 'Foto', { image_path_base: `chats/${GROUP_CONV_ID}/t1-0123456789abcdef` });
    const params = conv(GROUP_CONV_ID, { messageId: String(mine.id) });
    const res = await json(await DELETE_MESSAGE(req('/x', 'DELETE'), params));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: String(mine.id), conversationId: GROUP_CONV_ID, deleted: true });
    expect(mine).toMatchObject({ body: null, image_path_base: null, deleted_by: USER_ID });
    expect(files.quiet).toHaveBeenCalledWith([`chats/${GROUP_CONV_ID}/t1-0123456789abcdef`]);
    expect(w.published.at(-1)).toMatchObject({ action: 'deleted', messageId: String(mine.id) });
    expect((await DELETE_MESSAGE(req('/x', 'DELETE'), params)).status).toBe(200);
    expect(w.published.filter((e) => e.kind === 'message' && e.action === 'deleted')).toHaveLength(1);
    // Edit after delete → 409.
    expect((await json(await EDIT(req('/x', 'PATCH', { body: 'x' }), params))).body.details).toEqual({ reason: 'message_deleted' });
  });

  it('group managers delete anyone’s messages; plain members and DM partners do not', async () => {
    const byCarlos = addMessage(w, GROUP_CONV_ID, THIRD_USER_ID, 'Spam');
    const p = conv(GROUP_CONV_ID, { messageId: String(byCarlos.id) });
    expect((await json(await DELETE_MESSAGE(req('/x', 'DELETE'), p))).body.details).toEqual({ reason: 'not_allowed' });
    as(OTHER_USER_ID); // owner of the group
    expect((await DELETE_MESSAGE(req('/x', 'DELETE'), p)).status).toBe(200);
    expect(byCarlos.deleted_by).toBe(OTHER_USER_ID);

    const dm = addMessage(w, DM_ID, USER_ID, 'Mío');
    expect((await DELETE_MESSAGE(req('/x', 'DELETE'), conv(DM_ID, { messageId: String(dm.id) }))).status).toBe(403);
  });

  it('the meetup organiser moderates the meetup chat', async () => {
    const byAna = addMessage(w, MEETUP_CONV_ID, USER_ID, 'x');
    as(OTHER_USER_ID); // organiser
    expect((await DELETE_MESSAGE(req('/x', 'DELETE'), conv(MEETUP_CONV_ID, { messageId: String(byAna.id) }))).status).toBe(200);
  });
});

describe('reactions', () => {
  it('only whitelisted emojis', async () => {
    const m = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'x');
    const res = await json(await REACT(req('/x', 'PUT', { emoji: '💩' }), conv(GROUP_CONV_ID, { messageId: String(m.id) })));
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual({ field: 'emoji', code: 'invalid', allowed: [...REACTION_EMOJIS] });
  });

  it('adds (once), counts and removes; changes publish a reaction event', async () => {
    const m = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'x');
    const p = conv(GROUP_CONV_ID, { messageId: String(m.id) });
    const added = await json<{ reactions: unknown[] }>(await REACT(req('/x', 'PUT', { emoji: '👍' }), p));
    expect(added.body.data).toEqual({ messageId: String(m.id), reactions: [{ emoji: '👍', count: 1, reactedByMe: true }] });
    await REACT(req('/x', 'PUT', { emoji: '👍' }), p);
    expect(w.reactions).toHaveLength(1);
    expect(w.published.filter((e) => e.kind === 'message' && e.action === 'reaction')).toEqual([
      { kind: 'message', conversationId: GROUP_CONV_ID, messageId: String(m.id), action: 'reaction', actorId: USER_ID, emoji: '👍', added: true },
    ]);
    const removed = await json<{ reactions: unknown[] }>(await UNREACT(req('/x', 'DELETE', { emoji: '👍' }), p));
    expect(removed.body.data.reactions).toEqual([]);
    expect(w.published.at(-1)).toMatchObject({ action: 'reaction', added: false });
  });

  it('adding needs write permission; deleted or hidden messages → 404', async () => {
    const m = addMessage(w, DM_ID, OTHER_USER_ID, 'x');
    w.friendships.clear();
    expect((await json(await REACT(req('/x', 'PUT', { emoji: '👍' }), conv(DM_ID, { messageId: String(m.id) })))).body.details).toEqual({
      reason: 'not_friends',
    });
    const gone = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, null, { deleted_at: new Date() });
    expect((await REACT(req('/x', 'PUT', { emoji: '👍' }), conv(GROUP_CONV_ID, { messageId: String(gone.id) }))).status).toBe(404);
    const blocked = addMessage(w, GROUP_CONV_ID, THIRD_USER_ID, 'x');
    w.blocks.add(`${USER_ID}|${THIRD_USER_ID}`);
    expect((await REACT(req('/x', 'PUT', { emoji: '👍' }), conv(GROUP_CONV_ID, { messageId: String(blocked.id) }))).status).toBe(404);
  });
});

describe('read watermark, unread count and mute', () => {
  it('moves forward only, needs a message of the conversation, and clears the notifications when caught up', async () => {
    const a = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'a');
    const b = addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'b');
    w.conversationNotifications.push({ user_id: USER_ID, related_id: GROUP_CONV_ID, is_read: false });

    const first = await json<{ lastReadMessageId: string; unreadCount: number; chat: unknown }>(
      await READ(req('/x', 'POST', { messageId: String(a.id) }), conv(GROUP_CONV_ID))
    );
    expect(first.body.data).toMatchObject({ lastReadMessageId: String(a.id), unreadCount: 1, chat: { conversations: 1, messages: 1 } });
    expect(w.conversationNotifications[0].is_read).toBe(false);

    await READ(req('/x', 'POST', { messageId: String(b.id) }), conv(GROUP_CONV_ID));
    expect(w.conversationNotifications[0].is_read).toBe(true);
    const back = await json<{ lastReadMessageId: string }>(await READ(req('/x', 'POST', { messageId: String(a.id) }), conv(GROUP_CONV_ID)));
    expect(back.body.data.lastReadMessageId).toBe(String(b.id));
    expect(String(tagged('read')[0][0])).toContain('GREATEST(COALESCE(cm.last_read_message_id, 0), $3::bigint)');

    const elsewhere = addMessage(w, OTHER_CONV_ID, OTHER_USER_ID, 'x');
    const wrong = await json(await READ(req('/x', 'POST', { messageId: String(elsewhere.id) }), conv(GROUP_CONV_ID)));
    expect(wrong.status).toBe(400);
    expect(wrong.body.details).toEqual({ field: 'messageId', code: 'not_found' });
    expect((await READ(req('/x', 'POST', { messageId: String(a.id) }), conv(OTHER_CONV_ID))).status).toBe(404);
    expect((await READ(req('/x', 'POST', { messageId: 'x' }), conv(GROUP_CONV_ID))).status).toBe(400);
  });

  it('GET /chat/unread-count leaves out muted conversations', async () => {
    addMessage(w, GROUP_CONV_ID, OTHER_USER_ID, 'a');
    addMessage(w, DM_ID, OTHER_USER_ID, 'b');
    addMessage(w, DM_ID, OTHER_USER_ID, 'c');
    expect((await json(await UNREAD(req('/x'), noParams))).body.data).toEqual({ conversations: 2, messages: 3 });
    const until = new Date(Date.now() + 86_400_000).toISOString();
    const muted = await json(await MUTE(req('/x', 'PATCH', { mutedUntil: until }), conv(DM_ID)));
    expect(muted.body.data).toMatchObject({ conversationId: DM_ID, isMuted: true });
    expect((await json(await UNREAD(req('/x'), noParams))).body.data).toEqual({ conversations: 1, messages: 1 });
    // A muted member gets no notification.
    as(OTHER_USER_ID);
    await SEND(req('/x', 'POST', { body: 'hola' }), conv(DM_ID));
    expect(w.notifyCalls).toHaveLength(0);
    as(USER_ID);
    expect((await json(await MUTE(req('/x', 'PATCH', { mutedUntil: null }), conv(DM_ID)))).body.data).toMatchObject({ isMuted: false });
  });

  it('mute validation', async () => {
    const mute = async (body: unknown) => (await json(await MUTE(req('/x', 'PATCH', body), conv(DM_ID)))).body.details;
    expect(await mute({})).toEqual({ field: 'mutedUntil', code: 'required' });
    expect(await mute({ mutedUntil: 'tomorrow' })).toEqual({ field: 'mutedUntil', code: 'invalid' });
    expect(await mute({ mutedUntil: '2020-01-01T00:00:00Z' })).toEqual({ field: 'mutedUntil', code: 'past' });
    expect(await mute({ mutedUntil: null, extra: 1 })).toEqual({ field: 'extra' });
  });
});

describe('POST /conversations/:id/images', () => {
  const upload = (form: FormData, id = GROUP_CONV_ID) => {
    const request = new NextRequest('http://localhost/x', {
      method: 'POST',
      headers: { authorization: 'Bearer token' },
      body: form,
    }) as AuthenticatedRequest;
    return UPLOAD(request, conv(id));
  };
  const photo = () => new File([Buffer.from('fake-jpeg')], 'a.jpg', { type: 'image/jpeg' });

  it('stores the photo in the chats folder and sends a message with it', async () => {
    const form = new FormData();
    form.append('image', photo());
    form.append('body', ' Cima! ');
    const res = await json<ChatMessage>(await upload(form));
    expect(res.status).toBe(201);
    expect(files.process).toHaveBeenCalledWith(expect.any(Buffer), 'chats', GROUP_CONV_ID);
    expect(res.body.data).toMatchObject({ body: 'Cima!', imagePathBase: `chats/${GROUP_CONV_ID}/t1-0123456789abcdef` });
    expect(w.notifyCalls).toHaveLength(1);
  });

  it('checks permissions before processing; unknown fields and missing files are 400', async () => {
    w.meetup.status = 'cancelled';
    const form = new FormData();
    form.append('image', photo());
    expect((await upload(form, MEETUP_CONV_ID)).status).toBe(403);
    expect(files.process).not.toHaveBeenCalled();
    const unknown = new FormData();
    unknown.append('image', photo());
    unknown.append('url', 'http://evil.test/x.jpg');
    expect((await json(await upload(unknown))).body.details).toEqual({ field: 'url' });
    expect((await json(await upload(new FormData()))).body.details).toEqual({ field: 'image', code: 'required' });
  });

  it('deletes the stored files when the message cannot be saved', async () => {
    const form = new FormData();
    form.append('image', photo());
    form.append('replyToId', '999');
    const res = await upload(form);
    expect(res.status).toBe(400);
    expect(files.quiet).toHaveBeenCalledWith([`chats/${GROUP_CONV_ID}/t1-0123456789abcdef`]);
  });
});

describe('contract with apps/realtime', () => {
  it('the realtime chat badge counts exactly like GET /chat/unread-count', async () => {
    const store = readFileSync(join(__dirname, '../../../../../realtime/src/store.ts'), 'utf8');
    const realtime = await import('../../../../../realtime/src/store');
    const normalise = (s: string) => s.replace(/\s+/g, ' ').trim();
    expect(store).toContain('CHAT_UNREAD_SQL');
    expect(normalise(realtime.CHAT_UNREAD_SQL)).toBe(normalise(CHAT_UNREAD_SQL));
  });
});
