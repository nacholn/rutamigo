import type { Queryable } from '@/lib/db';
import type { WorkerConfig } from './config';
import { beatHeartbeat, removeHeartbeat } from './job-runs';
import { serializeError, type Logger } from './logger';
import { Scheduler, type JobDefinition, type LockPool } from './scheduler';

export interface WorkerDeps {
  pool: LockPool;
  db: Queryable;
  logger: Logger;
  config: WorkerConfig;
  jobs: JobDefinition[];
  /** Ends the database pool (last step of the shutdown). */
  closePool: () => Promise<void>;
}

export interface RunningWorker {
  scheduler: Scheduler;
  /** Idempotent graceful shutdown: stop scheduling, finish current jobs, drop heartbeat, close pool. */
  shutdown: (reason: string) => Promise<void>;
}

/** Starts the heartbeat and the scheduler. The first heartbeat is written before resolving. */
export async function startWorker(deps: WorkerDeps): Promise<RunningWorker> {
  const { db, logger, config } = deps;
  const startedAt = new Date();
  const beat = async () => {
    try {
      await beatHeartbeat(db, { workerId: config.workerId, startedAt, now: new Date(), version: config.version });
    } catch (error) {
      logger.error('heartbeat failed', { error: serializeError(error) });
    }
  };
  await beat();
  const heartbeat = setInterval(() => void beat(), config.heartbeatMs);

  const scheduler = new Scheduler(deps.jobs, { pool: deps.pool, db, workerId: config.workerId, logger });
  scheduler.start();
  logger.info('worker started', {
    jobs: deps.jobs.map((j) => ({ name: j.name, schedule: j.schedule, timeoutMs: j.timeoutMs })),
    heartbeatMs: config.heartbeatMs,
    version: config.version,
  });

  let stopping: Promise<void> | null = null;
  const shutdown = (reason: string): Promise<void> => {
    stopping ??= (async () => {
      logger.info('worker stopping', { reason, running: scheduler.runningJobs() });
      clearInterval(heartbeat);
      const aborted = await scheduler.stop(config.shutdownGraceMs);
      await removeHeartbeat(db, config.workerId).catch((error: unknown) =>
        logger.error('could not remove the heartbeat', { error: serializeError(error) })
      );
      await deps.closePool().catch((error: unknown) =>
        logger.error('could not close the pool', { error: serializeError(error) })
      );
      logger.info('worker stopped', { reason, aborted });
    })();
    return stopping;
  };
  return { scheduler, shutdown };
}
