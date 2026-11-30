/**
 * Docker healthcheck of the worker: exit 0 when THIS container's heartbeat (worker_id =
 * hostname, or WORKER_ID) is fresher than 3 heartbeat periods, 1 otherwise (stale, missing or
 * database unreachable). `npm run worker:health -w backend` / `node worker/health.js` in the image.
 */
import { closeDbPool, query } from '@/lib/db';
import { heartbeatMaxAgeMs, readWorkerConfig } from './config';
import { isHeartbeatFresh } from './job-runs';

async function health(): Promise<number> {
  const config = readWorkerConfig();
  try {
    const fresh = await isHeartbeatFresh({ query }, config.workerId, heartbeatMaxAgeMs(config));
    if (!fresh) console.error(`worker ${config.workerId}: heartbeat missing or stale`);
    return fresh ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`worker ${config.workerId}: health query failed: ${message}`);
    return 1;
  } finally {
    await closeDbPool().catch(() => undefined);
  }
}

void health().then((code) => process.exit(code));
