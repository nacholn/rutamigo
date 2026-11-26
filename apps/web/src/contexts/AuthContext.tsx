'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import type { Profile } from '@rutamigo/config';
import { privateApi } from '@/lib/api';
import { signOut as supabaseSignOut } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';

/**
 * - loading:          checking the session or loading the profile
 * - signedOut:        no session
 * - needsOnboarding:  session, but no profile yet (GET /api/private/me → 404)
 * - ready:            session and profile
 * - blocked:          the account was blocked from the admin panel (403); signed out locally
 * - error:            the profile could not be loaded (network / server); `reloadProfile` retries
 */
export type AuthStatus = 'loading' | 'signedOut' | 'needsOnboarding' | 'ready' | 'blocked' | 'error';

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  profile: Profile | null;
  /** After onboarding or a settings save: the profile the backend returned. */
  setProfile: (profile: Profile) => void;
  reloadProfile: () => Promise<void>;
  /** Signs out on this device and loads `redirectTo` (default: '/'). */
  signOut: (redirectTo?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfileState] = useState<Profile | null>(null);
  /** The user whose profile is loaded or loading: token refreshes do not reload it. */
  const loadedFor = useRef<string | null>(null);
  /** A user-initiated sign-out is navigating away: ignore the SIGNED_OUT event. */
  const leaving = useRef(false);

  const reloadProfile = useCallback(async () => {
    setStatus('loading');
    const res = await privateApi<Profile>('/api/private/me');
    if (res.ok) {
      setProfileState(res.data);
      setStatus('ready');
      return;
    }
    setProfileState(null);
    const reason = (res.details as { reason?: string } | undefined)?.reason;
    if (res.status === 404 && reason === 'no_profile') {
      setStatus('needsOnboarding');
    } else if (res.status === 403 && reason === 'blocked') {
      setStatus('blocked');
      loadedFor.current = null;
      await supabaseSignOut();
    } else if (res.status === 401) {
      setStatus('signedOut');
    } else {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    let auth: ReturnType<typeof getSupabase>['auth'];
    try {
      auth = getSupabase().auth;
    } catch (error) {
      console.error('[Auth] Supabase is not configured:', error);
      setStatus('signedOut');
      return;
    }

    const {
      data: { subscription },
    } = auth.onAuthStateChange((_event, session) => {
      if (leaving.current) return;
      setUser(session?.user ?? null);

      if (!session) {
        loadedFor.current = null;
        setProfileState(null);
        // A blocked account is signed out on purpose: keep telling the user why.
        setStatus((current) => (current === 'blocked' ? 'blocked' : 'signedOut'));
        return;
      }

      if (loadedFor.current === session.user.id) return;
      loadedFor.current = session.user.id;
      setStatus('loading');
      // supabase-js warns against awaiting its own calls inside this callback.
      setTimeout(() => void reloadProfile(), 0);
    });

    return () => subscription.unsubscribe();
  }, [reloadProfile]);

  const setProfile = useCallback((next: Profile) => {
    setProfileState(next);
    setStatus('ready');
  }, []);

  /**
   * Signs out and goes to `redirectTo` with a full page load (fresh state everywhere). Status
   * stays 'loading' meanwhile so page guards do not race it to the login page.
   */
  const signOut = useCallback(async (redirectTo = '/') => {
    leaving.current = true;
    setStatus('loading');
    await supabaseSignOut();
    window.location.replace(redirectTo);
  }, []);

  const value = useMemo(
    () => ({ status, user, profile, setProfile, reloadProfile, signOut }),
    [status, user, profile, setProfile, reloadProfile, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
