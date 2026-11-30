import { closeOverdueMeetups } from '@/lib/meetup-auto-close';
import type { JobDefinition } from '../scheduler';

const MINUTE = 60_000;

/** Finishes the meetups nobody closed (silent; SKIP LOCKED). */
export const meetupsAutoCloseJob: JobDefinition = {
  name: 'meetups-auto-close',
  schedule: { kind: 'interval', everyMs: 10 * MINUTE, offsetMs: 2 * MINUTE },
  timeoutMs: 5 * MINUTE,
  run: async ({ now }) => {
    const { closed } = await closeOverdueMeetups(now);
    return { closed };
  },
};
