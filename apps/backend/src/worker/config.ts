import { hostname } from 'node:os';
import type { JobDefinition } from './scheduler';

/**
 * Worker settings from the environment (all optional):
 *
 * - WORKER_ID: name in job_runs / worker_heartbeats (default: the hostname = container id).
 * - WORKER_HEARTBEAT_MS: heartbeat period (default 30 s). worker:health fails after 3 missed.
 * - WORKER_SHUTDOWN_GRACE_MS: how long SIGTERM waits for running jobs (default 25 s; compose
 *   gives the container 40 s before SIGKILL).
 * - WORKER_JOBS: comma list of job names to run (default: all). Unknown names fail at start.
 * - WORKER_INTERVAL_OVERRIDE_MS: dev/testing only. Every job runs on this interval (daily
 *   alignment off), e.g. 20000 to watch every job run within a minute.
 * - GIT_SHA: stored with the heartbeat.
 */
export interface WorkerConfig {
  workerId: string;
  heartbeatMs: number;
  shutdownGraceMs: number;
  enabledJobs: string[] | null;
  intervalOverrideMs: number | null;
  version: string | null;
}

const positiveInt = (raw: string | undefined, fallback: number, name: string): number => {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer (ms)`);
  return value;
};

export function readWorkerConfig(env: Record<string, string | undefined> = process.env): WorkerConfig {
  const jobs = (env.WORKER_JOBS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const override = env.WORKER_INTERVAL_OVERRIDE_MS?.trim();
  return {
    workerId: (env.WORKER_ID?.trim() || hostname()).slice(0, 128),
    heartbeatMs: positiveInt(env.WORKER_HEARTBEAT_MS, 30_000, 'WORKER_HEARTBEAT_MS'),
    shutdownGraceMs: positiveInt(env.WORKER_SHUTDOWN_GRACE_MS, 25_000, 'WORKER_SHUTDOWN_GRACE_MS'),
    enabledJobs: jobs.length ? jobs : null,
    intervalOverrideMs: override ? positiveInt(override, 0, 'WORKER_INTERVAL_OVERRIDE_MS') : null,
    version: env.GIT_SHA?.trim().slice(0, 64) || null,
  };
}

/** The registered jobs filtered by WORKER_JOBS and with WORKER_INTERVAL_OVERRIDE_MS applied. */
export function selectJobs(jobs: readonly JobDefinition[], config: WorkerConfig): JobDefinition[] {
  if (config.enabledJobs) {
    const known = new Set(jobs.map((j) => j.name));
    const unknown = config.enabledJobs.filter((n) => !known.has(n));
    if (unknown.length) throw new Error(`Unknown job(s) in WORKER_JOBS: ${unknown.join(', ')}`);
  }
  const override = config.intervalOverrideMs;
  return jobs
    .filter((j) => !config.enabledJobs || config.enabledJobs.includes(j.name))
    .map((j) => (override ? { ...j, schedule: { kind: 'interval' as const, everyMs: override } } : j));
}

/** Healthy while the last heartbeat is younger than 3 periods. */
export const heartbeatMaxAgeMs = (config: Pick<WorkerConfig, 'heartbeatMs'>) => config.heartbeatMs * 3;
