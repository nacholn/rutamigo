import { act, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import AuthCallbackPage from '@/app/[locale]/auth/callback/page';
import { exchangeAuthCode, verifyEmailToken } from '@/lib/auth';
import { CALLBACK_TIMEOUT_MS } from '@/lib/auth-links';

const replace = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search),
}));

let status = 'loading';
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ status }) }));

vi.mock('@/lib/auth', () => ({
  exchangeAuthCode: vi.fn(),
  verifyEmailToken: vi.fn(),
}));

const mockedVerify = vi.mocked(verifyEmailToken);
const mockedExchange = vi.mocked(exchangeAuthCode);

/** Opens the callback with this query string (and hash), as Supabase would. */
function open(query: string, hash = '') {
  search = query;
  window.history.replaceState(null, '', `/es/auth/callback${query}${hash}`);
  return render(
    <NextIntlClientProvider locale="es" messages={es}>
      <AuthCallbackPage />
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  status = 'loading';
  mockedVerify.mockResolvedValue({ error: null });
  mockedExchange.mockResolvedValue({ error: null });
});

afterEach(() => vi.useRealTimers());

describe('auth callback', () => {
  it('verifies a token_hash link (any device) and goes to the onboarding', async () => {
    const view = open('?token_hash=abc&type=signup');
    await act(async () => {});
    expect(mockedVerify).toHaveBeenCalledWith('abc', 'signup');
    expect(mockedExchange).not.toHaveBeenCalled();

    status = 'needsOnboarding';
    view.rerender(
      <NextIntlClientProvider locale="es" messages={es}>
        <AuthCallbackPage />
      </NextIntlClientProvider>
    );
    expect(replace).toHaveBeenCalledWith('/es/onboarding');
  });

  it('sends a recovery link to the new-password page', async () => {
    status = 'ready';
    open('?token_hash=abc&type=recovery');
    await act(async () => {});
    expect(mockedVerify).toHaveBeenCalledWith('abc', 'recovery');
    expect(replace).toHaveBeenCalledWith('/es/reset-password');
  });

  it('still exchanges PKCE codes (Google, default templates)', async () => {
    status = 'ready';
    open('?code=xyz');
    await act(async () => {});
    expect(mockedExchange).toHaveBeenCalledWith('xyz');
    expect(replace).toHaveBeenCalledWith('/es/private');
  });

  it('shows the error screen for an error in the hash, without calling Supabase', async () => {
    open('', '#error=access_denied&error_code=otp_expired');
    expect(await screen.findByText('No hemos podido completar el acceso.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('El enlace ha caducado');
    expect(mockedVerify).not.toHaveBeenCalled();
    expect(mockedExchange).not.toHaveBeenCalled();
  });

  it('gives up after the timeout instead of spinning forever', async () => {
    vi.useFakeTimers();
    mockedExchange.mockReturnValue(new Promise(() => {})); // never answers
    open('?code=xyz');
    expect(screen.queryByText('No hemos podido completar el acceso.')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(CALLBACK_TIMEOUT_MS);
    });
    expect(screen.getByText('No hemos podido completar el acceso.')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});
