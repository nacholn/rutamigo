import { afterEach, describe, expect, it, vi } from 'vitest';
import { readWorkerConfig } from '@/worker/config';
import { createLogger, serializeError } from '@/worker/logger';
import type { JobDefinition } from '@/worker/scheduler';
import { startWorker } from '@/worker/worker';

afterEach(() => vi.useRealTimers());

function setup(jobs: JobDefinition[] = []) {
  const calls: string[] = [];
  const db = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO worker_heartbeats')) calls.push('beat');
      if (sql.includes('DELETE FROM worker_heartbeats')) calls.push('remove-heartbeat');
      if (sql.includes('INSERT INTO job_runs')) calls.push('job-run');
      return { rows: [], rowCount: 1 } as never;
    }),
  };
  const pool = {
    connect: async () => ({
      query: async (sql: string) => ({ rows: [sql.includes('try_advisory') ? { locked: true } : {}], rowCount: 1 }) as never,
      release: () => {},
    }),
  };
  const closePool = vi.fn(async () => {
    calls.push('close-pool');
  });
  const lines: string[] = [];
  const logger = createLogger({ service: 'worker' }, { stdout: (l) => lines.push(l), stderr: (l) => lines.push(l) });
  const config = readWorkerConfig({ WORKER_ID: 'w1', WORKER_HEARTBEAT_MS: '1000', WORKER_SHUTDOWN_GRACE_MS: '5000' });
  return { calls, db, deps: { pool, db, logger, config, jobs, closePool }, closePool, lines };
}

describe('startWorker', () => {
  it('beats before starting, keeps beating, and shuts down gracefully once', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00.500Z'));
    let finish: (() => void) | undefined;
    const job: JobDefinition = {
      name: 'slow',
      schedule: { kind: 'interval', everyMs: 1000 },
      timeoutMs: 60_000,
      run: () => new Promise((resolve) => (finish = () => resolve({ ok: 1 }))),
    };
    const { calls, deps, closePool, lines } = setup([job]);
    const worker = await startWorker(deps);
    expect(calls).toEqual(['beat']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls.filter((c) => c === 'beat')).toHaveLength(2);
    expect(worker.scheduler.runningJobs()).toEqual(['slow']);

    const first = worker.shutdown('SIGTERM');
    const second = worker.shutdown('SIGINT');
    expect(second).toBe(first);
    await vi.advanceTimersByTimeAsync(100);
    expect(closePool).not.toHaveBeenCalled(); // still waiting for the running job
    finish?.();
    await first;
    // The job finished and was recorded before the heartbeat went and the pool closed.
    expect(calls.slice(-3)).toEqual(['job-run', 'remove-heartbeat', 'close-pool']);
    expect(closePool).toHaveBeenCalledTimes(1);
    const beats = calls.filter((c) => c === 'beat').length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.filter((c) => c === 'beat')).toHaveLength(beats);
    const msgs = lines.map((l) => JSON.parse(l).msg);
    expect(msgs).toContain('worker started');
    expect(msgs).toContain('worker stopped');
  });

  it('a failing heartbeat is logged, not thrown', async () => {
    const { deps, lines } = setup();
    deps.db.query.mockRejectedValueOnce(new Error('db down'));
    const worker = await startWorker(deps);
    expect(lines.some((l) => JSON.parse(l).msg === 'heartbeat failed')).toBe(true);
    await worker.shutdown('test');
  });
});

describe('logger', () => {
  it('writes one JSON line per entry: info to stdout, errors to stderr', () => {
    const out: string[] = [];
    const err: string[] = [];
    const log = createLogger({ service: 'worker' }, { stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
    log.child({ job: 'x' }).info('hello', { n: 1 });
    log.error('bad', { error: new Error('boom') });
    expect(JSON.parse(out[0])).toMatchObject({ level: 'info', msg: 'hello', service: 'worker', job: 'x', n: 1 });
    expect(JSON.parse(err[0])).toMatchObject({ level: 'error', msg: 'bad', error: { name: 'Error', message: 'boom' } });
    expect(serializeError('plain')).toEqual({ message: 'plain' });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    log.info('circular', { circular });
    expect(JSON.parse(out[1])).toMatchObject({ msg: 'circular', unserializable: true });
  });
});
