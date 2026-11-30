import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** A verified access token: whose it is and when it stops being valid (epoch ms). */
export interface VerifiedToken {
  userId: string;
  expiresAt: number;
}

/** Verifies a Supabase access token. Null = invalid or expired. Throws only when Supabase is down. */
export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken | null>;
}

/**
 * The `exp` claim (seconds) of a JWT, as epoch ms. Only read AFTER Supabase validated the
 * token (signature, expiry, revocation), so decoding without verifying is safe here.
 */
export function jwtExpiresAt(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const exp = (payload as { exp?: unknown } | null)?.exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

const MAX_TOKEN_LENGTH = 8192;

/**
 * Same verification as the backend's withAuth: `supabase.auth.getUser(token)` (Supabase checks
 * signature, expiry and that the session still exists). The anon key is enough for this call.
 */
export function createSupabaseVerifier(url: string, anonKey: string): TokenVerifier {
  const client: SupabaseClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  return {
    async verify(token) {
      if (!token || token.length > MAX_TOKEN_LENGTH) return null;
      const { data, error } = await client.auth.getUser(token);
      if (error) {
        // 4xx = bad/expired token; anything else (network, 5xx) is an outage, not a rejection.
        const status = (error as { status?: number }).status;
        if (status !== undefined && status >= 400 && status < 500) return null;
        throw error;
      }
      if (!data.user) return null;
      const expiresAt = jwtExpiresAt(token);
      if (expiresAt === null || expiresAt <= Date.now()) return null;
      return { userId: data.user.id, expiresAt };
    },
  };
}
