import type { DbEvent, DbMembershipEvent, DbMessageEvent } from '@rutamigo/config';
import type { Queryable } from './db';
import { EVENTS_CHANNEL } from './notifications';

/**
 * `pg_notify('ra_events', …)` for the chat: message and membership events, all in one
 * statement. Inside a transaction NOTIFY is delivered on COMMIT (and dropped on ROLLBACK), so
 * call it with the transaction client. Payloads carry ids only (NOTIFY is limited to 8000 bytes):
 * apps/realtime SELECTs what it needs.
 */
export async function publishDbEvents(db: Queryable, events: DbEvent[]): Promise<void> {
  if (events.length === 0) return;
  await db.query('/* chat:publish */ SELECT pg_notify($1, payload) FROM unnest($2::text[]) AS payload', [
    EVENTS_CHANNEL,
    events.map((e) => JSON.stringify(e)),
  ]);
}

export const messageEvent = (
  conversationId: string,
  messageId: string,
  action: DbMessageEvent['action'],
  extra: Pick<DbMessageEvent, 'actorId' | 'emoji' | 'added'> = {}
): DbMessageEvent => ({ kind: 'message', conversationId, messageId, action, ...extra });

export const membershipEvent = (
  userId: string,
  conversationId: string,
  action: DbMembershipEvent['action']
): DbMembershipEvent => ({ kind: 'membership', userId, scope: 'conversation', id: conversationId, action });
