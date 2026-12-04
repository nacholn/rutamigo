import {
  DEMO_IMPORT_LIMITS,
  isDemoGroupSlug,
  isDemoMeetupSlug,
  normalizeDemoEmail,
  parseMessageBody,
  type DemoImportItemResult,
  type DemoImportResult,
} from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { activeUserIdsByEmail, checkEnvelope, invalidRow, isPlainObject, isReportRow, unknownKey, type Checked } from './import-common';

/**
 * Import of chat history from a JSON file (POST /api/webadmin/chats/import, seed data). Each
 * item is one chat — a group's (`group: slug`) or a meetup's (`meetup: slug`) — with its
 * messages in chronological order, each with its sender's email and date.
 *
 * Not through postMessage: that one rate-limits, notifies (NOTIFY + push) and dates every
 * message NOW(). Here the messages are inserted with their own `created_at`, in order (ids must
 * follow the dates: unread and paging go by id), in one transaction per chat holding the
 * conversation's lock; the conversation's last message and everyone's read mark move to the
 * newest one, so the history does not show as unread. Silent: no events, no push.
 *
 * Key: the first message (sender + date + body). The system messages the group import left
 * (`member_joined`, dated at import time) are moved to just before the history, so dates and
 * ids still agree; a chat with user messages newer than the history is refused.
 */

const ITEM_FIELDS: readonly string[] = ['group', 'meetup', 'messages'];
const MESSAGE_FIELDS: readonly string[] = ['from', 'sentAt', 'body', 'replyTo'];
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export interface PreparedMessage {
  from: string;
  sentAt: Date;
  body: string;
  replyTo: number | null;
}

export interface PreparedThread {
  index: number;
  key: string;
  title: string;
  target: { kind: 'group' | 'meetup'; slug: string };
  messages: PreparedMessage[];
}

export type MessageBundleCheck = { ok: true; items: Checked<PreparedThread>[] } | { ok: false; error: string; field: string };

/** Validates the file and every thread (no database access). */
export function checkMessageBundle(body: Record<string, unknown>, now: Date = new Date()): MessageBundleCheck {
  const envelope = checkEnvelope(body);
  if (!envelope.ok) return envelope;
  const seen = new Set<string>();
  const items = envelope.items.map((raw, index): Checked<PreparedThread> => {
    const item = isPlainObject(raw) ? raw : {};
    const kind = item.group !== undefined ? 'group' : 'meetup';
    const slug = typeof item[kind] === 'string' ? (item[kind] as string) : '';
    const key = `${kind}:${slug}`;
    const bad = (field: string) => invalidRow(index, key, slug, field);
    if (!isPlainObject(raw)) return bad('item');
    const extra = unknownKey(item, ITEM_FIELDS);
    if (extra) return bad(extra);
    if ((item.group === undefined) === (item.meetup === undefined)) return bad('group');
    if (kind === 'group' ? !isDemoGroupSlug(slug) : !isDemoMeetupSlug(slug)) return bad(kind);
    if (seen.has(key)) return bad(kind);
    seen.add(key);

    const raws = item.messages;
    if (!Array.isArray(raws) || raws.length === 0 || raws.length > DEMO_IMPORT_LIMITS.maxMessagesPerThread) {
      return bad('messages');
    }
    const messages: PreparedMessage[] = [];
    for (const [i, rawMessage] of raws.entries()) {
      const field = (name: string) => bad(`messages.${i}.${name}`);
      if (!isPlainObject(rawMessage)) return bad(`messages.${i}`);
      const unknown = unknownKey(rawMessage, MESSAGE_FIELDS);
      if (unknown) return field(unknown);
      const from = normalizeDemoEmail(rawMessage.from);
      if (!from) return field('from');
      if (typeof rawMessage.sentAt !== 'string' || !ISO_INSTANT_RE.test(rawMessage.sentAt)) return field('sentAt');
      const sentAt = new Date(rawMessage.sentAt);
      const previous = messages[messages.length - 1];
      if (Number.isNaN(sentAt.getTime()) || sentAt > now || (previous && sentAt < previous.sentAt)) return field('sentAt');
      const text = parseMessageBody(rawMessage.body);
      if (!text.ok) return field('body');
      let replyTo: number | null = null;
      if (rawMessage.replyTo !== undefined) {
        if (!Number.isInteger(rawMessage.replyTo) || (rawMessage.replyTo as number) < 0 || (rawMessage.replyTo as number) >= i) {
          return field('replyTo');
        }
        replyTo = rawMessage.replyTo as number;
      }
      messages.push({ from, sentAt, body: text.value, replyTo });
    }
    return { index, key, title: slug, target: { kind, slug }, messages };
  });
  return { ok: true, items };
}

async function conversationOf(target: PreparedThread['target']): Promise<string | null> {
  const result =
    target.kind === 'group'
      ? await query<{ id: string }>(
          `/* import:chat-group */ SELECT c.id FROM conversations c JOIN groups g ON g.id = c.group_id
           WHERE g.slug = $1 AND g.is_active`,
          [target.slug]
        )
      : await query<{ id: string }>(
          `/* import:chat-meetup */ SELECT c.id FROM conversations c JOIN meetups m ON m.id = c.meetup_id
           WHERE m.slug = $1`,
          [target.slug]
        );
  return result.rows[0]?.id ?? null;
}

async function activeChatMembers(conversationId: string): Promise<Set<string>> {
  const result = await query<{ user_id: string }>(
    '/* import:chat-members */ SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL',
    [conversationId]
  );
  return new Set(result.rows.map((r) => r.user_id));
}

async function alreadyImported(conversationId: string, first: PreparedMessage, senderId: string): Promise<boolean> {
  const result = await query(
    `/* import:chat-exists */ SELECT 1 FROM messages
     WHERE conversation_id = $1 AND sender_id = $2 AND kind = 'user' AND created_at = $3::timestamptz AND body = $4`,
    [conversationId, senderId, first.sentAt.toISOString(), first.body]
  );
  return (result.rowCount ?? 0) > 0;
}

async function hasNewerUserMessages(conversationId: string, since: Date): Promise<boolean> {
  const result = await query(
    `/* import:chat-newer */ SELECT 1 FROM messages
     WHERE conversation_id = $1 AND kind = 'user' AND created_at >= $2::timestamptz LIMIT 1`,
    [conversationId, since.toISOString()]
  );
  return (result.rowCount ?? 0) > 0;
}

async function insertHistory(db: Queryable, conversationId: string, thread: PreparedThread, senders: string[]): Promise<number> {
  await db.query('/* import:chat-lock */ SELECT id FROM conversations WHERE id = $1 FOR UPDATE', [conversationId]);
  const first = thread.messages[0].sentAt;
  // System messages newer than the history (the group import's member_joined) move before it.
  await db.query(
    `/* import:chat-system-redate */ UPDATE messages SET created_at = $2::timestamptz - INTERVAL '1 minute'
     WHERE conversation_id = $1 AND kind = 'system' AND created_at >= $2::timestamptz`,
    [conversationId, first.toISOString()]
  );
  const ids: string[] = [];
  for (const [i, m] of thread.messages.entries()) {
    const inserted = await db.query<{ id: string }>(
      `/* import:chat-message */ INSERT INTO messages (conversation_id, sender_id, kind, body, reply_to_id, created_at)
       VALUES ($1, $2, 'user', $3, $4, $5::timestamptz) RETURNING id::text AS id`,
      [conversationId, senders[i], m.body, m.replyTo === null ? null : ids[m.replyTo], m.sentAt.toISOString()]
    );
    ids.push(inserted.rows[0].id);
  }
  const last = ids[ids.length - 1];
  const lastAt = thread.messages[thread.messages.length - 1].sentAt.toISOString();
  await db.query(
    `/* import:chat-last */ UPDATE conversations SET last_message_id = $2, last_message_at = $3::timestamptz, updated_at = NOW()
     WHERE id = $1`,
    [conversationId, last, lastAt]
  );
  await db.query(
    `/* import:chat-read */ UPDATE conversation_members SET last_read_message_id = $2, last_read_at = $3::timestamptz
     WHERE conversation_id = $1 AND left_at IS NULL AND (last_read_message_id IS NULL OR last_read_message_id < $2)`,
    [conversationId, last, lastAt]
  );
  return ids.length;
}

/** Runs a checked bundle, one chat after another, each in its own transaction. */
export async function importMessageBundle(
  check: Extract<MessageBundleCheck, { ok: true }>,
  options: { dryRun: boolean }
): Promise<DemoImportResult> {
  const prepared = check.items.filter((i): i is PreparedThread => !isReportRow(i));
  const people = await activeUserIdsByEmail([...new Set(prepared.flatMap((t) => t.messages.map((m) => m.from)))]);
  const results: DemoImportItemResult[] = [];

  for (const item of check.items) {
    if (isReportRow(item)) {
      results.push(item);
      continue;
    }
    const row = { index: item.index, key: item.key, title: item.title };
    try {
      const conversationId = await conversationOf(item.target);
      if (!conversationId) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: item.target.kind });
        continue;
      }
      const missing = item.messages.findIndex((m) => !people.has(m.from));
      if (missing !== -1) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: `messages.${missing}.from` });
        continue;
      }
      const senders = item.messages.map((m) => people.get(m.from)!);
      if (await alreadyImported(conversationId, item.messages[0], senders[0])) {
        results.push({ ...row, status: 'skipped', reason: 'exists' });
        continue;
      }
      const members = await activeChatMembers(conversationId);
      const outsider = senders.findIndex((id) => !members.has(id));
      if (outsider !== -1) {
        results.push({ ...row, status: 'failed', reason: 'ref', field: `messages.${outsider}.from` });
        continue;
      }
      if (await hasNewerUserMessages(conversationId, item.messages[0].sentAt)) {
        results.push({ ...row, status: 'failed', reason: 'invalid', field: 'messages.0.sentAt' });
        continue;
      }
      if (options.dryRun) {
        results.push({ ...row, status: 'valid' });
        continue;
      }
      await withTransaction((db) => insertHistory(db, conversationId, item, senders));
      results.push({ ...row, status: 'created', id: conversationId });
    } catch (error) {
      console.error('[ChatImport] item error:', error);
      results.push({ ...row, status: 'failed', reason: 'error' });
    }
  }
  return { dryRun: options.dryRun, items: results };
}
