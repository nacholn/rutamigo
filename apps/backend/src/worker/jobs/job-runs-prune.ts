import { query } from '@/lib/db';
import { JOB_RUNS_KEEP_PER_JOB, pruneJobRuns, pruneStaleHeartbeats } from '../job-runs';
import type { JobDefinition } from '../scheduler';

/** Keeps the newest JOB_RUNS_KEEP_PER_JOB runs per job and drops heartbeats of gone workers. */
export const jobRunsPruneJob: JobDefinition = {
  name: 'job-runs-prune',
  schedule: { kind: 'daily', at: '03:45', timeZone: 'Europe/Madrid' },
  timeoutMs: 5 * 60_000,
  run: async ({ now }) => {
    const db = { query };
    const deleted = await pruneJobRuns(db, JOB_RUNS_KEEP_PER_JOB);
    const heartbeats = await pruneStaleHeartbeats(db, now);
    return { deleted, heartbeats };
  },
};
