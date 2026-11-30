import { addDays, localDateInZone, localDateTimeToInstant } from '@rutamigo/config';
import type { Queryable } from '@/lib/db';
import { recordJobRun, type JobRunStatus, type JobSummary } from './job-runs';
import { serializeError, type Logger } from './logger';

/**
 * The worker's scheduler (Block 6). Out of the web process: it runs in its own container
 * (`rutamigo-worker`), so a slow job never competes with API requests and several replicas are
 * safe.
 *
 * - Every job runs on its schedule: an interval aligned to the wall clock (every 5 min = :00,
 *   :05…, plus an optional offset to stagger jobs) or daily at HH:MM in a time zone.
 * - Each run holds `pg_try_advisory_lock(hashtextextended('job:<name>', 0))` on a dedicated
 *   connection; if another replica holds it the run is recorded as `skipped`.
 * - Timeout per job: the run is recorded as `error` and its AbortSignal fires (jobs check it
 *   between batches). The lock is kept until the run really settles (bounded by another
 *   `timeoutMs`) so a slow run never overlaps a run of another replica.
 * - Error isolation: runJob never throws; a failing job does not affect the others.
 * - The same job never overlaps itself in one process (a tick while it runs is dropped).
 * - stop(): no new runs, waits for the current ones (grace), then aborts them.
 */

export type JobSchedule =
  | { kind: 'interval'; everyMs: number; offsetMs?: number }
  | { kind: 'daily'; at: string; timeZone: string };

export interface JobContext {
  now: Date;
  signal: AbortSignal;
  workerId: string;
  logger: Logger;
}

export interface JobDefinition {
  name: string;
  schedule: JobSchedule;
  timeoutMs: number;
  run: (ctx: JobContext) => Promise<JobSummary>;
}

/** A pooled connection that can hold a session-level advisory lock. */
export interface LockClient extends Queryable {
  release(error?: Error | boolean): void;
}

export interface LockPool {
  connect(): Promise<LockClient>;
}

export interface SchedulerDeps {
  pool: LockPool;
  /** Where job_runs are written (the pool). */
  db: Queryable;
  workerId: string;
  logger: Logger;
  clock?: () => Date;
}

export interface JobOutcome {
  job: string;
  status: JobRunStatus;
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
  summary: JobSummary;
  error: string | null;
}

export const lockKey = (jobName: string) => `job:${jobName}`;

const LOCK_SQL = 'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked';
const UNLOCK_SQL = 'SELECT pg_advisory_unlock(hashtextextended($1, 0)) AS unlocked';

class JobTimeoutError extends Error {
  constructor(ms: number) {
    super(`timeout after ${ms} ms`);
    this.name = 'JobTimeoutError';
  }
}

/** The next instant strictly after `now` when the schedule fires. */
export function nextRunAt(schedule: JobSchedule, now: Date): Date {
  const t = now.getTime();
  if (schedule.kind === 'interval') {
    const every = Math.max(1, schedule.everyMs);
    const offset = (((schedule.offsetMs ?? 0) % every) + every) % every;
    return new Date(Math.floor((t - offset) / every) * every + every + offset);
  }
  const today = localDateInZone(now, schedule.timeZone);
  const candidate = localDateTimeToInstant(today, schedule.at, schedule.timeZone);
  if (candidate && candidate.getTime() > t) return candidate;
  const tomorrow = localDateTimeToInstant(addDays(today, 1), schedule.at, schedule.timeZone);
  if (!tomorrow) throw new RangeError(`Invalid daily schedule ${schedule.at} ${schedule.timeZone}`);
  return tomorrow;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * One run of `job` under its advisory lock, recorded in job_runs. Never throws.
 * `external` lets the scheduler abort it on shutdown.
 */
export async function runJob(job: JobDefinition, deps: SchedulerDeps, external?: AbortSignal): Promise<JobOutcome> {
  const clock = deps.clock ?? (() => new Date());
  const log = deps.logger.child({ job: job.name });
  const startedAt = clock();
  let status: JobRunStatus = 'ok';
  let summary: JobSummary = {};
  let error: string | null = null;

  let client: LockClient | null = null;
  let locked = false;
  try {
    client = await deps.pool.connect();
    const lock = await client.query<{ locked: boolean }>(LOCK_SQL, [lockKey(job.name)]);
    locked = lock.rows[0]?.locked === true;
    if (!locked) {
      status = 'skipped';
      summary = { reason: 'locked' };
    } else {
      const controller = new AbortController();
      const onExternal = () => controller.abort(external?.reason);
      external?.addEventListener('abort', onExternal, { once: true });
      if (external?.aborted) controller.abort(external.reason);

      const running = job.run({ now: startedAt, signal: controller.signal, workerId: deps.workerId, logger: log });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new JobTimeoutError(job.timeoutMs)), job.timeoutMs);
      });
      try {
        summary = (await Promise.race([running, timeout])) ?? {};
      } catch (err) {
        if (err instanceof JobTimeoutError) {
          controller.abort(err);
          // Keep the lock until the run settles (bounded), so no other replica overlaps it.
          await Promise.race([running.catch(() => undefined), delay(job.timeoutMs)]);
        }
        throw err;
      } finally {
        clearTimeout(timer);
        external?.removeEventListener('abort', onExternal);
      }
    }
  } catch (err) {
    status = 'error';
    error = err instanceof Error ? err.message || err.name : String(err);
    log.error('job failed', { error: serializeError(err) });
  } finally {
    if (client) {
      if (locked) {
        await client.query(UNLOCK_SQL, [lockKey(job.name)]).catch((err: unknown) => {
          log.error('advisory unlock failed', { error: serializeError(err) });
        });
      }
      client.release();
    }
  }

  const finishedAt = clock();
  const outcome: JobOutcome = {
    job: job.name,
    status,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
    summary,
    error,
  };
  try {
    await recordJobRun(deps.db, {
      jobName: job.name,
      workerId: deps.workerId,
      startedAt,
      finishedAt,
      status,
      summary,
      error,
    });
  } catch (err) {
    log.error('could not record the run', { error: serializeError(err) });
  }
  const fields = { status, durationMs: outcome.durationMs, summary };
  if (status === 'error') log.error('job finished', { ...fields, error });
  else log.info('job finished', fields);
  return outcome;
}

export class Scheduler {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly running = new Map<string, Promise<JobOutcome>>();
  private readonly shutdown = new AbortController();
  private started = false;
  private stopping = false;

  constructor(
    private readonly jobs: readonly JobDefinition[],
    private readonly deps: SchedulerDeps
  ) {
    const names = new Set<string>();
    for (const job of jobs) {
      if (names.has(job.name)) throw new Error(`Duplicated job name: ${job.name}`);
      names.add(job.name);
    }
  }

  private now(): Date {
    return (this.deps.clock ?? (() => new Date()))();
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    for (const job of this.jobs) this.schedule(job);
  }

  private schedule(job: JobDefinition): void {
    if (this.stopping) return;
    const now = this.now();
    const next = nextRunAt(job.schedule, now);
    const wait = Math.max(0, next.getTime() - now.getTime());
    this.deps.logger.info('job scheduled', { job: job.name, nextRunAt: next.toISOString() });
    this.timers.set(
      job.name,
      setTimeout(() => {
        this.timers.delete(job.name);
        this.tick(job);
      }, wait)
    );
  }

  private tick(job: JobDefinition): void {
    if (this.stopping) return;
    if (this.running.has(job.name)) {
      this.deps.logger.warn('previous run still in progress, tick dropped', { job: job.name });
      this.schedule(job);
      return;
    }
    const run = runJob(job, this.deps, this.shutdown.signal).finally(() => {
      this.running.delete(job.name);
      this.schedule(job);
    });
    this.running.set(job.name, run);
  }

  /** Names of the jobs running right now. */
  runningJobs(): string[] {
    return [...this.running.keys()];
  }

  /** Runs one job now, outside its schedule (tests, `--once`). */
  runNow(name: string): Promise<JobOutcome> {
    const job = this.jobs.find((j) => j.name === name);
    if (!job) return Promise.reject(new Error(`Unknown job: ${name}`));
    return runJob(job, this.deps, this.shutdown.signal);
  }

  /**
   * Graceful stop: no new runs; waits up to `graceMs` for the running ones, then aborts their
   * signals and waits for them to settle. Resolves with the names that had to be aborted.
   */
  async stop(graceMs: number): Promise<string[]> {
    this.stopping = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    const pending = [...this.running.values()];
    if (pending.length === 0) return [];
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const finished = await Promise.race([
      Promise.allSettled(pending).then(() => true),
      new Promise<boolean>((resolve) => {
        graceTimer = setTimeout(() => resolve(false), graceMs);
      }),
    ]);
    clearTimeout(graceTimer);
    if (finished) return [];
    const aborted = this.runningJobs();
    this.deps.logger.warn('shutdown grace expired, aborting running jobs', { jobs: aborted });
    this.shutdown.abort(new Error('shutdown'));
    // A job that ignores its signal must not keep the process alive forever.
    await Promise.race([Promise.allSettled([...this.running.values()]), delay(graceMs)]);
    return aborted;
  }
}
