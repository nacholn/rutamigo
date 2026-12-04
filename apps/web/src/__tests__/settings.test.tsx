import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIVACY_DEFAULTS, type PrivacySettings } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, privateDownload, type ApiResult } from '@/lib/api';
import { setFlashToast } from '@/lib/account';
import { socialErrorKey } from '@/lib/social';
import { useRelationshipActions } from '@/hooks/useRelationshipActions';
import { FlashToast } from '@/components/providers/FlashToast';
import { ShellBadgesProvider } from '@/contexts/ShellBadgesContext';
import SettingsPage from '@/app/[locale]/private/settings/page';
import { PrivacySettingsForm } from '@/app/[locale]/private/settings/privacy/PrivacySettingsForm';
import { DeleteAccountView } from '@/app/[locale]/private/settings/delete-account/DeleteAccountView';
import OldNotificationPreferencesPage from '@/app/[locale]/private/profile/notifications/page';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn(), privateDownload: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({
  pathname: '/es/private/settings',
  replace: vi.fn(),
  push: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  redirect: nav.redirect,
}));

const auth = vi.hoisted(() => ({ signOut: vi.fn(), setProfile: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    profile: {
      userId: 'u-ana',
      name: 'Ana García',
      email: 'ana@example.com',
      locale: 'es',
      avatarPathBase: null,
      municipality: null,
      sports: [],
    },
    signOut: auth.signOut,
    setProfile: auth.setProfile,
  }),
}));

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ mode: 'system', resolved: 'light', setMode: vi.fn() }),
}));

const api = vi.mocked(privateApi);
const download = vi.mocked(privateDownload);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown, error = 'Error'): ApiResult<never> => ({ ok: false, error, status, details });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    <ShellBadgesProvider>{children}</ShellBadgesProvider>
  </NextIntlClientProvider>
);

beforeEach(() => {
  api.mockReset();
  download.mockReset();
  Object.values(toasts).forEach((fn) => fn.mockReset());
  auth.signOut.mockReset();
  auth.setProfile.mockReset();
  nav.redirect.mockClear();
  window.sessionStorage.clear();
});

describe('Settings hub: download my data', () => {
  it('shows progress while the export downloads and a toast when it is ready', async () => {
    api.mockResolvedValue(ok({ received: 0 }));
    let finish: (value: Awaited<ReturnType<typeof privateDownload>>) => void = () => {};
    download.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<SettingsPage />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: /Descargar mis datos/ }));

    const busy = await screen.findByRole('button', { name: /Preparando tus datos/ });
    expect(busy).toBeDisabled();
    expect(download).toHaveBeenCalledWith('/api/private/me/export');

    await act(async () => finish({ ok: true, blob: new Blob(['{}']), filename: 'data.json', status: 200 }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(es.settings.download.done));
    expect(screen.getByRole('button', { name: /Descargar mis datos/ })).toBeEnabled();
  });

  it('shows an error toast when the export fails', async () => {
    api.mockResolvedValue(ok({ received: 0 }));
    download.mockResolvedValue({ ok: false, error: 'network', status: 0 });
    render(<SettingsPage />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: /Descargar mis datos/ }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(es.settings.download.error));
  });
});

describe('PrivacySettingsForm', () => {
  const saved: PrivacySettings = { ...PRIVACY_DEFAULTS };

  it('shows a skeleton, then the four settings with their current values', async () => {
    api.mockResolvedValueOnce(ok(saved));
    render(<PrivacySettingsForm />, { wrapper });
    expect(screen.getByRole('heading', { level: 1, name: 'Privacidad' })).toBeInTheDocument();
    const profileGroup = await screen.findByRole('group', { name: es.privacy.profileVisibility.title });
    expect(within(profileGroup).getByRole('radio', { name: /Todo el mundo/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: es.privacy.showInPeople.title })).toBeChecked();
    expect(
      within(screen.getByRole('group', { name: es.privacy.activityVisibility.title })).getAllByRole('radio')
    ).toHaveLength(3);
    expect(
      within(screen.getByRole('group', { name: es.privacy.friendRequestsFrom.title })).getByRole('radio', {
        name: /Todo el mundo/,
      })
    ).toBeChecked();
    expect(api).toHaveBeenCalledWith('/api/private/me/privacy');
  });

  it('saves only the changed field at once, with a toast', async () => {
    api.mockResolvedValueOnce(ok(saved));
    api.mockResolvedValueOnce(ok({ ...saved, friendRequestsFrom: 'shared_groups' }));
    render(<PrivacySettingsForm />, { wrapper });
    const group = await screen.findByRole('group', { name: es.privacy.friendRequestsFrom.title });
    fireEvent.click(within(group).getByRole('radio', { name: /Gente de tus grupos/ }));

    expect(within(group).getByRole('radio', { name: /Gente de tus grupos/ })).toBeChecked();
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(es.privacy.saved));
    expect(api).toHaveBeenLastCalledWith('/api/private/me/privacy', {
      method: 'PATCH',
      json: { friendRequestsFrom: 'shared_groups' },
    });
  });

  it('rolls back the control and shows an error toast when the save fails', async () => {
    api.mockResolvedValueOnce(ok(saved));
    api.mockResolvedValueOnce(fail(500));
    render(<PrivacySettingsForm />, { wrapper });
    const toggle = await screen.findByRole('switch', { name: es.privacy.showInPeople.title });
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();

    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(es.privacy.error));
    expect(screen.getByRole('switch', { name: es.privacy.showInPeople.title })).toBeChecked();
    expect(api).toHaveBeenLastCalledWith('/api/private/me/privacy', { method: 'PATCH', json: { showInPeople: false } });
  });

  it('shows an error state with retry when loading fails', async () => {
    api.mockResolvedValueOnce(fail(500));
    api.mockResolvedValueOnce(ok(saved));
    render(<PrivacySettingsForm />, { wrapper });
    expect(await screen.findByText(es.privacy.loadError)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.common.retry }));
    expect(await screen.findByRole('switch', { name: es.privacy.showInPeople.title })).toBeInTheDocument();
  });
});

describe('DeleteAccountView', () => {
  const confirmInput = () => screen.getByLabelText(/Escribe DELETE para confirmar/);
  const submit = () => screen.getByRole('button', { name: es.account.delete.submit });

  it('explains the consequences and keeps the button disabled until DELETE is typed', () => {
    render(<DeleteAccountView />, { wrapper });
    expect(screen.getByText(/A los 30 días se borra todo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Descargar mis datos/ })).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    fireEvent.change(confirmInput(), { target: { value: 'delete' } });
    expect(submit()).toBeDisabled();
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    expect(submit()).toBeEnabled();
  });

  it('asks for a final confirmation, deletes, and signs out with a toast for the next page', async () => {
    api.mockResolvedValueOnce(
      ok({ deleted: true, deletedAt: '2026-12-04T10:00:00.000Z', purgeAfter: '2027-01-03T10:00:00.000Z' })
    );
    render(<DeleteAccountView />, { wrapper });
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    fireEvent.click(submit());

    const dialog = await screen.findByRole('alertdialog', { name: es.account.delete.dialogTitle });
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: es.account.delete.dialogConfirm }));

    await waitFor(() => expect(auth.signOut).toHaveBeenCalledWith('/es'));
    expect(api).toHaveBeenCalledWith('/api/private/me', { method: 'DELETE', json: { confirm: 'DELETE' } });
    expect(window.sessionStorage.getItem('ra_flash_toast')).toBe('accountDeleted');
  });

  it('shows the mismatch error from the API and does not sign out', async () => {
    api.mockResolvedValueOnce(fail(400, { field: 'confirm', code: 'confirmation_mismatch' }));
    render(<DeleteAccountView />, { wrapper });
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    fireEvent.click(submit());
    fireEvent.click(await screen.findByRole('button', { name: es.account.delete.dialogConfirm }));
    expect(await screen.findByText('Escribe DELETE exactamente para confirmar.')).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('shows a toast on other errors', async () => {
    api.mockResolvedValueOnce(fail(500));
    render(<DeleteAccountView />, { wrapper });
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    fireEvent.click(submit());
    fireEvent.click(await screen.findByRole('button', { name: es.account.delete.dialogConfirm }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(es.account.delete.error));
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe('FlashToast', () => {
  it('shows the account-deleted toast once after the reload', async () => {
    setFlashToast('accountDeleted');
    render(<FlashToast />, { wrapper });
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(es.account.delete.done));
    expect(window.sessionStorage.getItem('ra_flash_toast')).toBeNull();
  });
});

describe('old notification preferences URL', () => {
  it('redirects to Settings → Notifications in the same locale', async () => {
    await expect(OldNotificationPreferencesPage({ params: Promise.resolve({ locale: 'en' }) })).rejects.toThrow(
      'NEXT_REDIRECT'
    );
    expect(nav.redirect).toHaveBeenCalledWith('/en/private/settings/notifications');
  });
});

describe('friend requests closed', () => {
  it('maps the 403 reason and shows its toast when sending a request', async () => {
    const closed = fail(403, { reason: 'friend_requests_closed' });
    expect(socialErrorKey(closed)).toBe('requestsClosed');
    api.mockResolvedValueOnce(closed);
    const { result } = renderHook(() => useRelationshipActions('u-luis'), { wrapper });
    await act(async () => {
      await result.current.send();
    });
    expect(toasts.error).toHaveBeenCalledWith(es.social.errors.requestsClosed);
  });
});
