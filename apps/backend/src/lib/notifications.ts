import type { NotificationType } from '@rutamigo/config';
import { query, type Queryable } from './db';

/**
 * In-app notifications. Only the type and references are stored (no translated text): the web
 * renders the message from `type`, `actor_id` and `data`. For now this only inserts the row;
 * push and realtime delivery come later (Block 7) behind this same function.
 */
export interface NewNotification {
  userId: string;
  type: NotificationType;
  actorId?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
  /** Locale-less path in the web, e.g. `/private/contacts?tab=requests`. */
  actionUrl?: string | null;
  data?: Record<string, unknown>;
}

export async function createNotification(
  input: NewNotification,
  db: Queryable = { query }
): Promise<void> {
  await db.query(
    `INSERT INTO notifications (user_id, type, actor_id, related_type, related_id, action_url, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      input.userId,
      input.type,
      input.actorId ?? null,
      input.relatedType ?? null,
      input.relatedId ?? null,
      input.actionUrl ?? null,
      JSON.stringify(input.data ?? {}),
    ]
  );
}

/**
 * Best effort: a notification that fails to be stored never fails the action that caused it
 * (the friendship already exists). Call it after the transaction commits.
 */
export async function notify(input: NewNotification): Promise<void> {
  try {
    await createNotification(input);
  } catch (error) {
    console.error('[Notifications] Failed to create a notification:', error);
  }
}
