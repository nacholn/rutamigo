import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { SupabaseClient } from '@supabase/supabase-js';
import messages from '@/messages/es.json';

const state = vi.hoisted(() => ({
  native: true,
  ios: false,
  googleConfig: { webClientId: 'web.apps.googleusercontent.com' } as { webClientId: string } | null,
  googleSignIn: vi.fn(),
  appleSignIn: vi.fn(),
  oauth: vi.fn(),
  idToken: vi.fn(),
}));

vi.mock('@/lib/native/native-path', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/native/native-path')>()),
  get isNativeBuild() {
    return state.native;
  },
}));

vi.mock('@/lib/native/native-google', () => {
  class NativeGoogleCancelled extends Error {}
  return { NativeGoogleCancelled, nativeGoogleConfig: () => state.googleConfig, nativeGoogleSignIn: state.googleSignIn };
});

vi.mock('@/lib/native/native-apple', () => {
  class NativeAppleCancelled extends Error {}
  return { NativeAppleCancelled, nativeAppleSignIn: state.appleSignIn, isNativeIos: async () => state.ios };
});

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { signInWithOAuth: state.oauth, signInWithIdToken: state.idToken, updateUser: vi.fn().mockResolvedValue({ error: null }) },
  }),
}));

const { nativeSignIn } = await import('@/lib/native/native-auth');
const { NativeGoogleCancelled } = await import('@/lib/native/native-google');
const { GoogleButton } = await import('@/components/auth/GoogleButton');
const { AppleButton } = await import('@/components/auth/AppleButton');

const a = messages.auth;

function fakeSupabase() {
  const signInWithIdToken = vi.fn().mockResolvedValue({ error: null });
  const updateUser = vi.fn().mockResolvedValue({ error: null });
  return { client: { auth: { signInWithIdToken, updateUser } } as unknown as SupabaseClient, signInWithIdToken, updateUser };
}

describe('nativeSignIn', () => {
  beforeEach(() => {
    state.googleConfig = { webClientId: 'web.apps.googleusercontent.com' };
    state.googleSignIn.mockReset();
    state.appleSignIn.mockReset();
  });

  it('hands the Google ID token and raw nonce to Supabase', async () => {
    state.googleSignIn.mockResolvedValue({ idToken: 'g-token', nonce: 'raw' });
    const sb = fakeSupabase();
    expect(await nativeSignIn(sb.client, 'google')).toEqual({ ok: true });
    expect(sb.signInWithIdToken).toHaveBeenCalledWith({ provider: 'google', token: 'g-token', nonce: 'raw' });
  });

  it('reports a closed account picker as cancelled, not as an error', async () => {
    state.googleSignIn.mockRejectedValue(new NativeGoogleCancelled());
    expect(await nativeSignIn(fakeSupabase().client, 'google')).toEqual({ ok: false, cancelled: true });
  });

  it('fails clearly when the Google client id is missing from the build', async () => {
    state.googleConfig = null;
    expect(await nativeSignIn(fakeSupabase().client, 'google')).toMatchObject({ ok: false, cancelled: false });
    expect(state.googleSignIn).not.toHaveBeenCalled();
  });

  it('signs in with Apple and keeps the name Apple only sends once', async () => {
    state.appleSignIn.mockResolvedValue({ idToken: 'a-token', nonce: 'raw', fullName: 'Ana Pérez' });
    const sb = fakeSupabase();
    expect(await nativeSignIn(sb.client, 'apple')).toEqual({ ok: true });
    expect(sb.updateUser).toHaveBeenCalledWith({ data: { full_name: 'Ana Pérez' } });
  });

  it('passes Supabase errors on', async () => {
    state.appleSignIn.mockResolvedValue({ idToken: 'a-token', nonce: 'raw', fullName: null });
    const sb = fakeSupabase();
    sb.signInWithIdToken.mockResolvedValue({ error: { message: 'Invalid nonce' } });
    expect(await nativeSignIn(sb.client, 'apple')).toEqual({ ok: false, cancelled: false, message: 'Invalid nonce' });
    expect(sb.updateUser).not.toHaveBeenCalled();
  });
});

describe('Google and Apple buttons', () => {
  const onError = vi.fn();
  const renderButtons = () =>
    render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <GoogleButton onError={onError} />
        <AppleButton onError={onError} />
      </NextIntlClientProvider>
    );

  beforeEach(() => {
    state.native = true;
    state.ios = false;
    state.googleConfig = { webClientId: 'web.apps.googleusercontent.com' };
    state.googleSignIn.mockReset();
    state.oauth.mockReset().mockResolvedValue({ error: null });
    state.idToken.mockReset().mockResolvedValue({ error: null });
    onError.mockReset();
  });

  it('offers Sign in with Apple only in the iOS app', async () => {
    state.ios = true;
    renderButtons();
    expect(await screen.findByRole('button', { name: a.apple })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: a.google })).toBeInTheDocument();
  });

  it('has no Apple button on Android', async () => {
    renderButtons();
    await waitFor(() => expect(screen.queryByRole('button', { name: a.apple })).not.toBeInTheDocument());
  });

  it('never shows Apple on the website', async () => {
    state.native = false;
    state.ios = true;
    renderButtons();
    await waitFor(() => expect(screen.getByRole('button', { name: a.google })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: a.apple })).not.toBeInTheDocument();
  });

  it('uses the native account picker in the app, not the OAuth redirect', async () => {
    state.googleSignIn.mockResolvedValue({ idToken: 'g-token', nonce: 'raw' });
    renderButtons();
    fireEvent.click(screen.getByRole('button', { name: a.google }));
    await waitFor(() => expect(state.idToken).toHaveBeenCalledWith({ provider: 'google', token: 'g-token', nonce: 'raw' }));
    expect(state.oauth).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('says nothing when the user closes the account picker', async () => {
    state.googleSignIn.mockRejectedValue(new NativeGoogleCancelled());
    renderButtons();
    const button = screen.getByRole('button', { name: a.google });
    fireEvent.click(button);
    await waitFor(() => expect(button).not.toBeDisabled());
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps the OAuth redirect on the website', async () => {
    state.native = false;
    renderButtons();
    fireEvent.click(screen.getByRole('button', { name: a.google }));
    await waitFor(() => expect(state.oauth).toHaveBeenCalled());
    expect(state.googleSignIn).not.toHaveBeenCalled();
  });
});
