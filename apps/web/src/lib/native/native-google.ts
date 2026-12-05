/**
 * Native Google sign-in for the Capacitor app: the system account picker
 * (Android Credential Manager / iOS Google Sign-In SDK) returns an ID token that
 * Supabase accepts through signInWithIdToken. No browser window is involved.
 *
 * Needs NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID (the Web OAuth client already configured
 * in Supabase's Google provider) and, for iOS, NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID.
 * See docs/deployment/FEATURE_NATIVE_APPS.md for the Google Cloud / Supabase setup.
 */

export interface NativeGoogleConfig {
  webClientId: string;
  iosClientId?: string;
}

export function nativeGoogleConfig(): NativeGoogleConfig | null {
  const webClientId = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) return null;
  return { webClientId, iosClientId: process.env.NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined };
}

/** Random nonce for Supabase plus its SHA-256 hex digest for Google. */
export async function createNoncePair(): Promise<{ raw: string; hashed: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

/** Thrown when the user closes the account picker: not an error worth showing. */
export class NativeGoogleCancelled extends Error {}

const isCancellation = (err: unknown) => /cancel/i.test(err instanceof Error ? err.message : String(err));

let initialized: Promise<void> | null = null;

/**
 * Opens the system Google account picker and returns the ID token (minted with the
 * hashed nonce) together with the raw nonce Supabase must receive.
 */
export async function nativeGoogleSignIn(config: NativeGoogleConfig): Promise<{ idToken: string; nonce: string }> {
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  initialized ??= SocialLogin.initialize({
    google: {
      webClientId: config.webClientId,
      iOSClientId: config.iosClientId,
      iOSServerClientId: config.webClientId,
      mode: 'online',
    },
  }).catch((err: unknown) => {
    initialized = null;
    throw err;
  });
  await initialized;

  const nonce = await createNoncePair();
  try {
    const res = await SocialLogin.login({
      provider: 'google',
      // No `scopes`: the ID token already carries email/profile (default OIDC scopes),
      // and custom scopes on Android require changing MainActivity.
      options: { nonce: nonce.hashed },
    });
    const idToken = res.provider === 'google' && 'idToken' in res.result ? res.result.idToken : null;
    if (!idToken) throw new Error('Google sign-in returned no ID token');
    return { idToken, nonce: nonce.raw };
  } catch (err) {
    if (isCancellation(err)) throw new NativeGoogleCancelled();
    throw err;
  }
}
