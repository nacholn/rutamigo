import { env } from '@/lib/env';
import { deliverPendingPushes } from '@/lib/push-delivery';
import type { JobDefinition } from '../scheduler';

const SECOND = 1000;

let warnedNotConfigured = false;

/** Test hook: forget that the "not configured" warning was logged. */
export const resetPushSendWarning = () => {
  warnedNotConfigured = false;
};

/**
 * Web Push (Block 7b): sends what notify() queued in push_outbox, every 20 s. Without VAPID
 * keys it does nothing (logs that once per process); rows wait until the keys exist (or are
 * pruned). See docs/features/FEATURE_PUSH.md.
 */
export const pushSendJob: JobDefinition = {
  name: 'push-send',
  schedule: { kind: 'interval', everyMs: 20 * SECOND, offsetMs: 5 * SECOND },
  timeoutMs: 18 * SECOND,
  run: async ({ now, signal, logger }) => {
    if (!env.isWebPushConfigured) {
      if (!warnedNotConfigured) {
        warnedNotConfigured = true;
        logger.warn('web push not configured (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY): push-send skips');
      }
      return { skipped: 'not_configured' };
    }
    return { ...(await deliverPendingPushes(now, { signal, budgetMs: 12 * SECOND })) };
  },
};
