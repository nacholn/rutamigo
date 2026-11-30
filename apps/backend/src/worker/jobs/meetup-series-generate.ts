import { generateSeriesOccurrences } from '@/lib/meetup-series';
import type { JobDefinition } from '../scheduler';

const MINUTE = 60_000;

/** Materialises the missing occurrences of every active series (idempotent, per-series locks). */
export const meetupSeriesGenerateJob: JobDefinition = {
  name: 'meetup-series-generate',
  schedule: { kind: 'interval', everyMs: 15 * MINUTE, offsetMs: 1 * MINUTE },
  timeoutMs: 10 * MINUTE,
  run: async ({ now }) => {
    const { series, skipped, created } = await generateSeriesOccurrences(now);
    return { series, skipped, created };
  },
};
