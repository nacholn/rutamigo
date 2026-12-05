import type { SupabaseClient } from '@supabase/supabase-js';
import { NativeAppleCancelled, nativeAppleSignIn } from './native-apple';
import { NativeGoogleCancelled, nativeGoogleConfig, nativeGoogleSignIn } from './native-google';

export type NativeSignInResult = { ok: true } | { ok: false; cancelled: true } | { ok: false; cancelled: false; message: string };

export type NativeProvider = 'google' | 'apple';

/**
 * Signs in inside the native app with the system Google account picker or the Apple ID
 * sheet: the provider returns an ID token that Supabase accepts through signInWithIdToken.
 * No browser round trip, so no redirect URL or custom scheme is involved.
 *
 * Apple only sends the user's name on the first authorization: it is saved in the user
 * metadata (`full_name`) so the onboarding can pre-fill it, as it does for Google.
 */
export async function nativeSignIn(supabase: SupabaseClient, provider: NativeProvider): Promise<NativeSignInResult> {
  try {
    if (provider === 'google') {
      const config = nativeGoogleConfig();
      if (!config) return { ok: false, cancelled: false, message: 'NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID is not set' };
      const { idToken, nonce } = await nativeGoogleSignIn(config);
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce });
      return error ? { ok: false, cancelled: false, message: error.message } : { ok: true };
    }

    const { idToken, nonce, fullName } = await nativeAppleSignIn();
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: idToken, nonce });
    if (error) return { ok: false, cancelled: false, message: error.message };
    if (fullName) {
      const { error: nameError } = await supabase.auth.updateUser({ data: { full_name: fullName } });
      if (nameError) console.error('[NativeAuth] Could not save the Apple name:', nameError.message);
    }
    return { ok: true };
  } catch (err) {
    if (err instanceof NativeGoogleCancelled || err instanceof NativeAppleCancelled) return { ok: false, cancelled: true };
    return { ok: false, cancelled: false, message: err instanceof Error ? err.message : String(err) };
  }
}
