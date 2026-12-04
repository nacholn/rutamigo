import { ACCOUNT_PURGE_AFTER_DAYS } from '@rutamigo/config';
import { query, withTransaction, type Queryable } from './db';
import { getSupabaseAdmin } from './supabase-admin';

/**
 * Worker job `purge-deleted-accounts` (docs/features/FEATURE_PRIVACY.md, FEATURE_WORKER.md).
 * For every profile whose deleted_at is older than ACCOUNT_PURGE_AFTER_DAYS:
 *
 * 1. deletes the Supabase auth user (an already missing user counts as done);
 * 2. in one transaction, blanks the texts of their chat messages (the rows stay as "deleted
 *    message" so replies and read marks keep working) and deletes the profile row. The foreign
 *    keys do the rest: CASCADE removes participations, comments, chat memberships, DMs, reactions,
 *    activity days and rankings; SET NULL keeps the meetups, routes, images and messages they
 *    authored without author.
 *
 * Idempotent: a person whose auth deletion fails is retried on the next run (the profile stays);
 * if the transaction fails after the auth deletion, the next run finds the auth user gone and
 * finishes. Without Supabase credentials it does nothing ({ skipped: 'not_configured' }).
 */

export const PURGE_BATCH_SIZE = 50;

export type DeleteAuthUser = (userId: string) => Promise<'deleted' | 'missing'>;

export type PurgeSummary =
  | { skipped: 'not_configured' }
  | { candidates: number; purged: number; authMissing: number; failed: number };

export const supabaseConfigured = (env: Record<string, string | undefined> = process.env): boolean =>
  Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);

/** Deletes the Supabase auth user. 404 / user_not_found = already gone. Other errors throw. */
export const deleteSupabaseUser: DeleteAuthUser = async (userId) => {
  const { error } = await getSupabaseAdmin().auth.admin.deleteUser(userId);
  if (!error) return 'deleted';
  const { status, code } = error as { status?: number; code?: string };
  if (status === 404 || code === 'user_not_found') return 'missing';
  throw new Error(`Supabase deleteUser failed (status ${status ?? 'unknown'})`);
};

/** Removes what is left of one deleted profile (only if it is still marked deleted). */
export async function purgeProfileRows(client: Queryable, userId: string): Promise<boolean> {
  await client.query(
    `/* purge:messages */ UPDATE messages
        SET body = NULL, image_path_base = NULL, deleted_at = COALESCE(deleted_at, NOW())
      WHERE sender_id = $1 AND kind = 'user' AND (deleted_at IS NULL OR body IS NOT NULL OR image_path_base IS NOT NULL)`,
    [userId]
  );
  const deleted = await client.query(
    '/* purge:profile */ DELETE FROM profiles WHERE user_id = $1 AND deleted_at IS NOT NULL',
    [userId]
  );
  return (deleted.rowCount ?? 0) > 0;
}

export async function purgeDeletedAccounts(
  now: Date,
  {
    signal,
    deleteAuthUser = deleteSupabaseUser,
    configured = supabaseConfigured(),
    db = { query },
    batchSize = PURGE_BATCH_SIZE,
    onError,
  }: {
    signal?: AbortSignal;
    deleteAuthUser?: DeleteAuthUser;
    configured?: boolean;
    db?: Queryable;
    batchSize?: number;
    onError?: (userId: string, error: unknown) => void;
  } = {}
): Promise<PurgeSummary> {
  if (!configured) return { skipped: 'not_configured' };

  const summary = { candidates: 0, purged: 0, authMissing: 0, failed: 0 };
  // Everyone tried in this run (purged or not) is left out of the next batches: a failure is
  // retried tomorrow, never in a loop.
  const seen: string[] = [];

  while (!signal?.aborted) {
    const batch = await db.query<{ user_id: string }>(
      `/* purge:candidates */ SELECT user_id FROM profiles
       WHERE deleted_at IS NOT NULL
         AND deleted_at < $1::timestamptz - make_interval(days => $2::int)
         AND NOT (user_id = ANY($3::uuid[]))
       ORDER BY deleted_at, user_id
       LIMIT $4`,
      [now.toISOString(), ACCOUNT_PURGE_AFTER_DAYS, [...seen], batchSize]
    );
    if (batch.rows.length === 0) break;
    summary.candidates += batch.rows.length;

    for (const { user_id: userId } of batch.rows) {
      if (signal?.aborted) break;
      seen.push(userId);
      try {
        if ((await deleteAuthUser(userId)) === 'missing') summary.authMissing += 1;
        if (await withTransaction((client) => purgeProfileRows(client, userId))) summary.purged += 1;
      } catch (error) {
        summary.failed += 1;
        onError?.(userId, error);
      }
    }
  }
  return summary;
}
