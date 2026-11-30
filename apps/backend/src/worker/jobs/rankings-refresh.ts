import { refreshRankings } from '@/lib/rankings-refresh';
import type { JobDefinition } from '../scheduler';

const MINUTE = 60_000;

/**
 * Monthly rankings (Block 11): recomputes the current month and, until the 3rd, the previous one
 * (finalizing it from that day). One aggregated statement per month plus one transaction per
 * (period, category), so hourly is cheap; :07 keeps it clear of the other jobs.
 */
export const rankingsRefreshJob: JobDefinition = {
  name: 'rankings-refresh',
  schedule: { kind: 'interval', everyMs: 60 * MINUTE, offsetMs: 7 * MINUTE },
  timeoutMs: 15 * MINUTE,
  run: async ({ now, signal }) => {
    const { results } = await refreshRankings(now, { signal });
    return {
      results: results.map((r) => ({
        period: r.period,
        category: r.category,
        status: r.status,
        rows: r.rows,
        ranked: r.ranked,
        removed: r.removed,
      })),
    };
  },
};
