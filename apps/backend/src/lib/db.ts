import { Pool, QueryResult, QueryResultRow, types } from 'pg';

// DATE columns have no time zone: hand back the raw 'YYYY-MM-DD' instead of a JS Date at
// local midnight, which toISOString() would shift back a day east of UTC.
types.setTypeParser(types.builtins.DATE, (value) => value);

let pool: Pool | null = null;

/** DATABASE_SSL=true/false forces it; otherwise SSL only in production. */
function getSslConfig(): boolean | { rejectUnauthorized: boolean } {
  const sslEnv = process.env.DATABASE_SSL;
  if (sslEnv === 'true') return { rejectUnauthorized: false };
  if (sslEnv === 'false') return false;
  return process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false;
}

export function getDbPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: getSslConfig(),
    });
  }
  return pool;
}

/** Ends the pool (the worker's graceful shutdown). The next getDbPool() opens a new one. */
export async function closeDbPool(): Promise<void> {
  const current = pool;
  pool = null;
  if (current) await current.end();
}

/** Parameterized queries only: `query('... WHERE id = $1', [id])`. */
export async function query<R extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<R>> {
  return getDbPool().query<R>(text, params);
}

/** Anything that runs a parameterized query: the pool (`query`) or a transaction client. */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<R>>;
}

/** Runs `fn` inside BEGIN/COMMIT on one client; any error rolls everything back. */
export async function withTransaction<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await getDbPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
