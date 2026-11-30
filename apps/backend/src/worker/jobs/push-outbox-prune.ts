import { prunePushOutbox } from '@/lib/push-delivery';
import type { JobDefinition } from '../scheduler';

/** Daily retention of push_outbox (finished > 7 days, stuck pending > 2 days), in batches. */
export const pushOutboxPruneJob: JobDefinition = {
  name: 'push-outbox-prune',
  schedule: { kind: 'daily', at: '03:50', timeZone: 'Europe/Madrid' },
  timeoutMs: 10 * 60_000,
  run: async ({ now }) => ({ deleted: await prunePushOutbox(now) }),
};
