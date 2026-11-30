import { REALTIME_DEFAULT_PORT } from '@rutamigo/config';

/**
 * Environment of apps/realtime. Supabase and CORS variables use the backend's names
 * (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY also accepted), so one .env section
 * can serve both.
 */
export interface RealtimeEnv {
  port: number;
  databaseUrl: string;
  databaseSsl: boolean | { rejectUnauthorized: boolean };
  supabaseUrl: string;
  supabaseAnonKey: string;
  allowedOrigins: string[];
  domain: string;
  isProduction: boolean;
  /** 'postgres' = @socket.io/postgres-adapter (several replicas); null = in-memory, one instance. */
  clusterAdapter: 'postgres' | null;
}

export type EnvSource = Record<string, string | undefined>;

const first = (source: EnvSource, ...keys: string[]): string => {
  for (const key of keys) {
    const value = source[key]?.trim();
    if (value) return value;
  }
  return '';
};

/** DATABASE_SSL=true/false forces it; otherwise SSL only in production (same as the backend). */
function sslConfig(source: EnvSource): boolean | { rejectUnauthorized: boolean } {
  if (source.DATABASE_SSL === 'true') return { rejectUnauthorized: false };
  if (source.DATABASE_SSL === 'false') return false;
  return source.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false;
}

/** Same list as the backend (env.ts default + cors.ts getAllowedOriginsFromEnv): list + app URL. */
export function allowedOriginsFrom(source: EnvSource): string[] {
  const list = (source.NEXT_PUBLIC_ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:3002')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const appUrl = source.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl && !list.includes(appUrl)) list.push(appUrl);
  return list;
}

/** Reads and validates the environment; throws listing every missing variable. */
export function loadEnv(source: EnvSource = process.env): RealtimeEnv {
  const databaseUrl = first(source, 'DATABASE_URL');
  const supabaseUrl = first(source, 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL');
  const supabaseAnonKey = first(source, 'SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY');
  const missing = [
    !databaseUrl && 'DATABASE_URL',
    !supabaseUrl && 'SUPABASE_URL',
    !supabaseAnonKey && 'SUPABASE_ANON_KEY',
  ].filter((name): name is string => Boolean(name));
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);

  const adapter = first(source, 'REALTIME_CLUSTER_ADAPTER').toLowerCase();
  if (adapter && adapter !== 'postgres') {
    throw new Error(`REALTIME_CLUSTER_ADAPTER must be "postgres" or empty (got "${adapter}")`);
  }

  return {
    port: Number(source.PORT) || REALTIME_DEFAULT_PORT,
    databaseUrl,
    databaseSsl: sslConfig(source),
    supabaseUrl,
    supabaseAnonKey,
    allowedOrigins: allowedOriginsFrom(source),
    domain: first(source, 'DOMAIN'),
    isProduction: source.NODE_ENV === 'production',
    clusterAdapter: adapter === 'postgres' ? 'postgres' : null,
  };
}
