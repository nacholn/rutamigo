import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/**
 * Browser Supabase client (public anon key). Only for Supabase Auth: sign-up, sign-in, Google,
 * password reset and the session. Our data always goes through the backend (publicApi /
 * privateApi), never through Supabase directly.
 *
 * PKCE flow: confirmation, reset and OAuth links come back to /[locale]/auth/callback?code=…,
 * which exchanges the code itself (detectSessionInUrl off, so it is never exchanged twice).
 */
export function getSupabase(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY');
    }
    client = createClient(url, anonKey, {
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
        storageKey: 'ra_auth',
      },
    });
  }
  return client;
}
