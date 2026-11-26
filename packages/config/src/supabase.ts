import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabaseClient: SupabaseClient | null = null;

/**
 * Browser/server Supabase client with the public anon key.
 * The backend uses its own service-role client (apps/backend/src/lib/supabase-admin.ts).
 */
export function createSupabaseClient(supabaseUrl?: string, supabaseKey?: string): SupabaseClient {
  const url = supabaseUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = supabaseKey || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  if (!url || !key) {
    throw new Error('Supabase URL and Key are required');
  }

  if (!supabaseClient) {
    supabaseClient = createClient(url, key);
  }

  return supabaseClient;
}

export function getSupabaseClient(): SupabaseClient {
  return supabaseClient ?? createSupabaseClient();
}
