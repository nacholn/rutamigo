/**
 * Worker entrypoint (Block 6): `npm run worker -w backend` in dev (tsx), `node worker/main.js`
 * in the rutamigo-worker image (esbuild bundle). See docs/features/FEATURE_WORKER.md.
 */
import { closeDbPool, getDbPool, query } from '@/lib/db';
import { readWorkerConfig, selectJobs } from './config';
import { defaultJobs } from './jobs';
import { createLogger, serializeError } from './logger';
import { startWorker } from './worker';

async function main(): Promise<void> {
  const config = readWorkerConfig();
  const logger = createLogger({ service: 'worker', workerId: config.workerId });
  if (!process.env.DATABASE_URL) {
    logger.error('DATABASE_URL is not set');
    process.exit(1);
  }

  const pool = getDbPool();
  // An idle client losing its connection emits 'error' on the pool: log it, never crash.
  pool.on('error', (error) => logger.error('idle database client error', { error: serializeError(error) }));
  process.on('unhandledRejection', (reason) => logger.error('unhandled rejection', { error: serializeError(reason) }));

  const worker = await startWorker({
    pool,
    db: { query },
    logger,
    config,
    jobs: selectJobs(defaultJobs(), config),
    closePool: closeDbPool,
  });

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void worker.shutdown(signal).then(() => process.exit(0));
    });
  }
}

main().catch((error: unknown) => {
  createLogger({ service: 'worker' }).error('worker failed to start', { error: serializeError(error) });
  process.exit(1);
});
