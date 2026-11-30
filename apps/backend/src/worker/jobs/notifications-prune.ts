import { pruneOldNotifications } from '@/lib/notifications';
import type { JobDefinition } from '../scheduler';

/** Daily retention of the inbox (read > 90 days, unread > 180), in batches. */
export const notificationsPruneJob: JobDefinition = {
  name: 'notifications-prune',
  schedule: { kind: 'daily', at: '03:30', timeZone: 'Europe/Madrid' },
  timeoutMs: 30 * 60_000,
  run: async ({ now }) => ({ deleted: await pruneOldNotifications(now) }),
};
