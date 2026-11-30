import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '@/worker/logger';
import { lockKey, nextRunAt, runJob, Scheduler, type JobDefinition, type SchedulerDeps } from '@/worker/scheduler';

/** A pool whose clients answer the advisory lock with `locked`, recording every call. */
function makeDeps({ locked = true }: { locked?: boolean } = {}) {
  const lockCalls: { sql: string; params: unknown[] }[] = [];
  const released = vi.fn();
  const runs: unknown[][] = [];
  const lines: string[] = [];
  const deps: SchedulerDeps = {
    pool: {
      connect: async () => ({
        query: async (sql: string, params: unknown[] = []) => {
          lockCalls.push({ sql, params });
          const row = sql.includes('pg_try_advisory_lock') ? { locked } : { unlocked: true };
          return { rows: [row], rowCount: 1 } as never;
        },
        release: released,
      }),
    },
    db: {
      query: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('INSERT INTO job_runs')) runs.push(params);
        return { rows: [], rowCount: 1 } as never;
      },
    },
    workerId: 'worker-1',
    logger: createLogger({}, { stdout: (l) => lines.push(l), stderr: (l) => lines.push(l) }),
  };
  return { deps, lockCalls, released, runs, lines };
}

const job = (overrides: Partial<JobDefinition> = {}): JobDefinition => ({
  name: 'test-job',
  schedule: { kind: 'interval', everyMs: 60_000 },
  timeoutMs: 1_000,
  run: async () => ({ done: 1 }),
  ...overrides,
});

// job_runs INSERT params: job_name, worker_id, started_at, finished_at, status, summary, error
const status = (params: unknown[]) => params[4];
const summary = (params: unknown[]) => JSON.parse(params[5] as string);

describe('nextRunAt', () => {
  it('aligns intervals to the wall clock, with an offset, strictly after now', () => {
    const at = (iso: string) => new Date(iso);
    const every5 = { kind: 'interval' as const, everyMs: 5 * 60_000 };
    expect(nextRunAt(every5, at('2026-12-01T10:02:10Z')).toISOString()).toBe('2026-12-01T10:05:00.000Z');
    expect(nextRunAt(every5, at('2026-12-01T10:05:00Z')).toISOString()).toBe('2026-12-01T10:10:00.000Z');
    const every15 = { kind: 'interval' as const, everyMs: 15 * 60_000, offsetMs: 60_000 };
    expect(nextRunAt(every15, at('2026-12-01T10:00:30Z')).toISOString()).toBe('2026-12-01T10:01:00.000Z');
    expect(nextRunAt(every15, at('2026-12-01T10:01:00Z')).toISOString()).toBe('2026-12-01T10:16:00.000Z');
  });

  it('runs daily jobs at the local time of the zone, across DST', () => {
    const daily = { kind: 'daily' as const, at: '03:30', timeZone: 'Europe/Madrid' };
    // Winter (UTC+1): 03:30 Madrid = 02:30 UTC.
    expect(nextRunAt(daily, new Date('2026-12-01T01:00:00Z')).toISOString()).toBe('2026-12-01T02:30:00.000Z');
    expect(nextRunAt(daily, new Date('2026-12-01T02:30:00Z')).toISOString()).toBe('2026-12-02T02:30:00.000Z');
    // Summer (UTC+2): 01:30 UTC.
    expect(nextRunAt(daily, new Date('2026-07-01T12:00:00Z')).toISOString()).toBe('2026-07-02T01:30:00.000Z');
  });
});

describe('runJob', () => {
  it('runs under the advisory lock of the job, records ok + summary and unlocks', async () => {
    const { deps, lockCalls, released, runs } = makeDeps();
    const run = vi.fn(async () => ({ created: 3 }));
    const outcome = await runJob(job({ run }), deps);

    expect(outcome.status).toBe('ok');
    expect(outcome.summary).toEqual({ created: 3 });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'worker-1', signal: expect.any(AbortSignal) }));
    expect(lockCalls[0].sql).toBe('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked');
    expect(lockCalls[0].params).toEqual([lockKey('test-job')]);
    expect(lockKey('test-job')).toBe('job:test-job');
    expect(lockCalls[1].sql).toContain('pg_advisory_unlock(hashtextextended($1, 0))');
    expect(released).toHaveBeenCalledTimes(1);

    expect(runs).toHaveLength(1);
    expect(runs[0].slice(0, 2)).toEqual(['test-job', 'worker-1']);
    expect(status(runs[0])).toBe('ok');
    expect(summary(runs[0])).toEqual({ created: 3 });
    expect(runs[0][6]).toBeNull();
  });

  it('records skipped without running when another replica holds the lock (and never unlocks it)', async () => {
    const { deps, lockCalls, released, runs } = makeDeps({ locked: false });
    const run = vi.fn(async () => ({}));
    const outcome = await runJob(job({ run }), deps);
    expect(outcome.status).toBe('skipped');
    expect(run).not.toHaveBeenCalled();
    expect(lockCalls).toHaveLength(1);
    expect(released).toHaveBeenCalledTimes(1);
    expect(status(runs[0])).toBe('skipped');
    expect(summary(runs[0])).toEqual({ reason: 'locked' });
  });

  it('never throws: a failing job is recorded as error with its message, and the lock is released', async () => {
    const { deps, lockCalls, runs, lines } = makeDeps();
    const outcome = await runJob(job({ run: async () => Promise.reject(new Error('boom')) }), deps);
    expect(outcome.status).toBe('error');
    expect(outcome.error).toBe('boom');
    expect(status(runs[0])).toBe('error');
    expect(runs[0][6]).toBe('boom');
    expect(lockCalls.some((c) => c.sql.includes('pg_advisory_unlock'))).toBe(true);
    expect(lines.some((l) => JSON.parse(l).level === 'error')).toBe(true);
  });

  it('records error when the database is unreachable', async () => {
    const { deps, runs } = makeDeps();
    deps.pool = { connect: async () => Promise.reject(new Error('ECONNREFUSED')) };
    const outcome = await runJob(job(), deps);
    expect(outcome.status).toBe('error');
    expect(runs[0][6]).toBe('ECONNREFUSED');
  });

  it('times out: records error, aborts the signal, and keeps the lock until the run settles', async () => {
    const { deps, lockCalls, runs } = makeDeps();
    let signal: AbortSignal | undefined;
    let settledAt = 0;
    const slow = job({
      timeoutMs: 20,
      run: ({ signal: s }) => {
        signal = s;
        return new Promise((resolve) =>
          s.addEventListener('abort', () =>
            setTimeout(() => {
              settledAt = lockCalls.length;
              resolve({});
            }, 10)
          )
        );
      },
    });
    const outcome = await runJob(slow, deps);
    expect(outcome.status).toBe('error');
    expect(outcome.error).toBe('timeout after 20 ms');
    expect(signal?.aborted).toBe(true);
    // The unlock happened after the run settled (only the lock call existed then).
    expect(settledAt).toBe(1);
    expect(lockCalls[1].sql).toContain('pg_advisory_unlock');
    expect(status(runs[0])).toBe('error');
  });

  it('survives a failure to record the run', async () => {
    const { deps } = makeDeps();
    deps.db = { query: async () => Promise.reject(new Error('disk full')) };
    await expect(runJob(job(), deps)).resolves.toMatchObject({ status: 'ok' });
  });
});

describe('Scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('rejects duplicated job names', () => {
    const { deps } = makeDeps();
    expect(() => new Scheduler([job(), job()], deps)).toThrow(/Duplicated job name/);
  });

  it('isolates errors: a failing job keeps its schedule and does not stop the others', async () => {
    const { deps, runs } = makeDeps();
    const good = vi.fn(async () => ({ ok: true }));
    const bad = vi.fn(async () => Promise.reject(new Error('bad')));
    const scheduler = new Scheduler(
      [job({ name: 'good', run: good }), job({ name: 'bad', run: bad })],
      deps
    );
    scheduler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(good).toHaveBeenCalledTimes(2);
    expect(bad).toHaveBeenCalledTimes(2);
    expect(runs.map((r) => `${r[0]}:${status(r)}`).sort()).toEqual(['bad:error', 'bad:error', 'good:ok', 'good:ok']);
    await scheduler.stop(1_000);
  });

  it('never overlaps a job with itself in one process', async () => {
    const { deps } = makeDeps();
    let resolveRun: (() => void) | undefined;
    const run = vi.fn(
      () =>
        new Promise<Record<string, unknown>>((r) => {
          resolveRun = () => r({});
        })
    );
    const scheduler = new Scheduler([job({ run, timeoutMs: 10 * 60_000 })], deps);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(scheduler.runningJobs()).toEqual(['test-job']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    resolveRun?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.runningJobs()).toEqual([]);
    await scheduler.stop(1_000);
  });

  it('graceful stop: waits for the running job to finish and schedules nothing else', async () => {
    const { deps, runs } = makeDeps();
    const run = vi.fn(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise<Record<string, unknown>>((resolve) => setTimeout(() => resolve({ aborted: signal.aborted }), 5_000))
    );
    const scheduler = new Scheduler([job({ run, timeoutMs: 60_000 })], deps);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(scheduler.runningJobs()).toEqual(['test-job']);

    const stopped = scheduler.stop(30_000);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(stopped).resolves.toEqual([]);
    expect(summary(runs[0])).toEqual({ aborted: false });

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('graceful stop: aborts the jobs still running after the grace period', async () => {
    const { deps, runs } = makeDeps();
    const run = ({ signal }: { signal: AbortSignal }) =>
      new Promise<Record<string, unknown>>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const scheduler = new Scheduler([job({ run, timeoutMs: 10 * 60_000 })], deps);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(60_000);

    const stopped = scheduler.stop(2_000);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(stopped).resolves.toEqual(['test-job']);
    expect(status(runs[0])).toBe('error');
    expect(runs[0][6]).toBe('aborted');
  });

  it('runNow runs a registered job immediately', async () => {
    vi.useRealTimers();
    const { deps } = makeDeps();
    const scheduler = new Scheduler([job()], deps);
    await expect(scheduler.runNow('test-job')).resolves.toMatchObject({ status: 'ok', summary: { done: 1 } });
    await expect(scheduler.runNow('nope')).rejects.toThrow(/Unknown job/);
  });
});
