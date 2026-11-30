import 'dotenv/config';
import { Client, Pool } from 'pg';
import { createAdapter } from '@socket.io/postgres-adapter';
import { createSupabaseVerifier } from './auth';
import { loadEnv } from './env';
import { PgEventListener } from './listener';
import { createLogger, errorFields } from './logger';
import { createRealtimeServer } from './server';
import { createPgStore } from './store';

/**
 * apps/realtime entry point: Socket.IO on PORT (3003), LISTEN ra_events, /health.
 * Graceful shutdown on SIGTERM/SIGINT (Docker stop): stop accepting, close sockets, close pg.
 */
async function main() {
  const logger = createLogger();
  const env = loadEnv();

  const pool = new Pool({ connectionString: env.databaseUrl, ssl: env.databaseSsl, max: 5 });
  pool.on('error', (error) => logger.error('pg_pool_error', errorFields(error)));
  // The adapter needs its own pool: it holds one connection for its LISTEN.
  const adapterPool =
    env.clusterAdapter === 'postgres'
      ? new Pool({ connectionString: env.databaseUrl, ssl: env.databaseSsl, max: 3 })
      : null;
  adapterPool?.on('error', (error) => logger.error('pg_adapter_pool_error', errorFields(error)));

  let listener: PgEventListener | null = null;

  const server = createRealtimeServer({
    verifier: createSupabaseVerifier(env.supabaseUrl, env.supabaseAnonKey),
    store: createPgStore(pool),
    logger,
    allowedOrigins: env.allowedOrigins,
    domain: env.domain,
    isListening: () => listener?.isConnected ?? false,
    configure: (io) => {
      if (adapterPool) {
        io.adapter(
          createAdapter(adapterPool, {
            errorHandler: (error) => logger.error('cluster_adapter_error', errorFields(error)),
          })
        );
      }
    },
  });

  listener = new PgEventListener({
    createClient: () => new Client({ connectionString: env.databaseUrl, ssl: env.databaseSsl }),
    onPayload: (payload) => server.handlePayload(payload),
    logger,
  });
  await listener.start();

  const port = await server.listen(env.port, '0.0.0.0');
  logger.info('realtime_started', { port, clusterAdapter: env.clusterAdapter ?? 'memory' });

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info('realtime_stopping', { signal });
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    try {
      await server.close();
      await listener?.close();
      await Promise.all([pool.end(), adapterPool?.end()]);
    } catch (error) {
      console.error('[realtime] shutdown error', error);
    }
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  console.error('[realtime] failed to start', error);
  process.exit(1);
});
