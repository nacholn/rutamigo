import {
  mergeNotificationPreferences,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
} from '@rutamigo/config';
import { query, type Queryable } from './db';

/**
 * profiles.notification_preferences = `{ [type]: { inApp, push, email } }`, possibly partial:
 * anything missing takes NOTIFICATION_DEFAULTS. notify() reads `inApp` straight from SQL.
 */

/** Merged with the defaults, or null when the user has no profile yet. */
export async function getNotificationPreferences(
  userId: string,
  db: Queryable = { query }
): Promise<NotificationPreferences | null> {
  const result = await db.query<{ notification_preferences: unknown }>(
    'SELECT notification_preferences FROM profiles WHERE user_id = $1',
    [userId]
  );
  return result.rows[0] ? mergeNotificationPreferences(result.rows[0].notification_preferences) : null;
}

/**
 * Applies a validated patch in one atomic statement: each type's channels are merged over what
 * is stored (a non-object stored value is replaced). Null when the user has no profile.
 */
export async function updateNotificationPreferences(
  userId: string,
  patch: NotificationPreferencesPatch,
  db: Queryable = { query }
): Promise<NotificationPreferences | null> {
  const result = await db.query<{ notification_preferences: unknown }>(
    `UPDATE profiles p
     SET notification_preferences = p.notification_preferences || COALESCE((
       SELECT jsonb_object_agg(
         e.key,
         CASE WHEN jsonb_typeof(p.notification_preferences -> e.key) = 'object'
              THEN p.notification_preferences -> e.key ELSE '{}'::jsonb END || e.value)
       FROM jsonb_each($2::jsonb) AS e), '{}'::jsonb)
     WHERE p.user_id = $1
     RETURNING p.notification_preferences`,
    [userId, JSON.stringify(patch)]
  );
  return result.rows[0] ? mergeNotificationPreferences(result.rows[0].notification_preferences) : null;
}
