import { purgeDeletedAccounts } from '@/lib/account-purge';
import type { JobDefinition } from '../scheduler';
import { serializeError } from '../logger';

/**
 * Daily purge of accounts deleted more than 30 days ago (Supabase auth user + profile row and
 * what cascades from it). See docs/features/FEATURE_PRIVACY.md. Needs NEXT_PUBLIC_SUPABASE_URL
 * and SUPABASE_SERVICE_ROLE_KEY in the worker; without them it records { skipped: 'not_configured' }.
 */
export const purgeDeletedAccountsJob: JobDefinition = {
  name: 'purge-deleted-accounts',
  schedule: { kind: 'daily', at: '04:10', timeZone: 'Europe/Madrid' },
  timeoutMs: 30 * 60_000,
  run: async ({ now, signal, logger }) => {
    const summary = await purgeDeletedAccounts(now, {
      signal,
      onError: (userId, error) => logger.error('account purge failed', { userId, error: serializeError(error) }),
    });
    if ('skipped' in summary) {
      logger.warn('Supabase not configured (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY): purge-deleted-accounts skips');
    }
    return { ...summary };
  },
};
