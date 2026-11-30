import type { Queryable } from '@/lib/db';

/**
 * Worker bookkeeping in the database: `job_runs` (one row per run) and `worker_heartbeats`
 * (one row per worker process, read by the Docker healthcheck). Migration 1801000000000_worker.
 */

export type JobRunStatus = 'ok' | 'error' | 'skipped';
export type JobSummary = Record<string, unknown>;

export interface JobRunRecord {
  jobName: string;
  workerId: string;
  startedAt: Date;
  finishedAt: Date;
  status: JobRunStatus;
  summary: JobSummary;
  error: string | null;
}

/** Longest error text stored (it is for operators, never shown to users). */
export const JOB_RUN_ERROR_MAX = 2000;
/** job-runs-prune keeps this many newest rows per job. */
export const JOB_RUNS_KEEP_PER_JOB = 1000;
/** Heartbeats not refreshed for this long belong to gone containers and are pruned. */
export const STALE_HEARTBEAT_HOURS = 24;

export async function recordJobRun(db: Queryable, run: JobRunRecord): Promise<void> {
  await db.query(
    `/* worker:job-run */ INSERT INTO job_runs (job_name, worker_id, started_at, finished_at, status, summary, error)
     VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6::jsonb, $7)`,
    [
      run.jobName,
      run.workerId,
      run.startedAt.toISOString(),
      run.finishedAt.toISOString(),
      run.status,
      JSON.stringify(run.summary),
      run.status === 'error' ? (run.error ?? 'unknown error').slice(0, JOB_RUN_ERROR_MAX) : null,
    ]
  );
}

/** Keeps the newest `keepPerJob` runs of every job; returns how many rows went. */
export async function pruneJobRuns(db: Queryable, keepPerJob = JOB_RUNS_KEEP_PER_JOB): Promise<number> {
  const result = await db.query(
    `/* worker:job-runs-prune */ DELETE FROM job_runs WHERE id IN (
       SELECT id FROM (
         SELECT id, row_number() OVER (PARTITION BY job_name ORDER BY started_at DESC, id DESC) AS rn
           FROM job_runs
       ) ranked
        WHERE rn > $1)`,
    [keepPerJob]
  );
  return result.rowCount ?? 0;
}

/** Deletes heartbeats of workers that stopped beating more than STALE_HEARTBEAT_HOURS ago. */
export async function pruneStaleHeartbeats(db: Queryable, now: Date): Promise<number> {
  const result = await db.query(
    `/* worker:heartbeats-prune */ DELETE FROM worker_heartbeats
      WHERE beat_at < $1::timestamptz - make_interval(hours => $2::int)`,
    [now.toISOString(), STALE_HEARTBEAT_HOURS]
  );
  return result.rowCount ?? 0;
}

export async function beatHeartbeat(
  db: Queryable,
  { workerId, startedAt, now, version }: { workerId: string; startedAt: Date; now: Date; version: string | null }
): Promise<void> {
  await db.query(
    `/* worker:heartbeat */ INSERT INTO worker_heartbeats (worker_id, started_at, beat_at, version)
     VALUES ($1, $2::timestamptz, $3::timestamptz, $4)
     ON CONFLICT (worker_id) DO UPDATE
       SET started_at = EXCLUDED.started_at, beat_at = EXCLUDED.beat_at, version = EXCLUDED.version`,
    [workerId, startedAt.toISOString(), now.toISOString(), version]
  );
}

export async function removeHeartbeat(db: Queryable, workerId: string): Promise<void> {
  await db.query('/* worker:heartbeat-remove */ DELETE FROM worker_heartbeats WHERE worker_id = $1', [workerId]);
}

/** True when this worker beat less than `maxAgeMs` ago (by the database clock). */
export async function isHeartbeatFresh(db: Queryable, workerId: string, maxAgeMs: number): Promise<boolean> {
  const result = await db.query<{ fresh: boolean }>(
    `/* worker:health */ SELECT beat_at > NOW() - make_interval(secs => $2::double precision) AS fresh
       FROM worker_heartbeats WHERE worker_id = $1`,
    [workerId, maxAgeMs / 1000]
  );
  return result.rows[0]?.fresh === true;
}
