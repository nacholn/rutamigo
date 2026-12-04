import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import { exploreTabPath, readExploreTab } from '@/lib/explore';
import { CreateSheet } from '@/components/layout/CreateSheet';
import { ExploreView } from '@/app/[locale]/private/explore/ExploreView';
import SettingsPage from '@/app/[locale]/private/settings/page';
import { ShellBadgesProvider } from '@/contexts/ShellBadgesContext';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const nav = vi.hoisted(() => ({ search: '', pathname: '/es/private/explore', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const auth = vi.hoisted(() => ({ signOut: vi.fn(), setProfile: vi.fn() }));
const profile = vi.hoisted(() => ({
  userId: 'u-ana',
  name: 'Ana García',
  email: 'ana@example.com',
  locale: 'es',
  avatarPathBase: null,
  municipality: null,
  sports: [],
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ profile, signOut: auth.signOut, setProfile: auth.setProfile }),
}));

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ mode: 'system', resolved: 'light', setMode: vi.fn() }),
}));

const api = vi.mocked(privateApi);
const emptyPage: ApiResult<unknown> = { ok: true, data: { items: [], nextCursor: null }, status: 200 };

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es}>
    <ShellBadgesProvider>{children}</ShellBadgesProvider>
  </NextIntlClientProvider>
);

beforeEach(() => {
  nav.search = '';
  nav.pathname = '/es/private/explore';
  api.mockReset();
  api.mockResolvedValue(emptyPage);
  auth.signOut.mockReset();
  auth.setProfile.mockReset();
  nav.replace.mockReset();
});

describe('CreateSheet', () => {
  function Host() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Abrir
        </button>
        <CreateSheet open={open} onClose={() => setOpen(false)} />
      </>
    );
  }

  it('is closed until opened, then offers meetup, route and group with descriptions', () => {
    render(<Host />, { wrapper });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));

    const dialog = screen.getByRole('dialog', { name: 'Crear' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const links = within(dialog).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/es/private/meetups/new',
      '/es/private/routes/new',
      '/es/private/groups/suggestions/new',
    ]);
    expect(within(dialog).getByRole('link', { name: /Nueva cita/ })).toHaveTextContent(es.create.meetup.description);
    expect(within(dialog).getByRole('link', { name: /Nueva ruta/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Proponer grupo/ })).toBeInTheDocument();
    // Motion respects prefers-reduced-motion.
    expect(dialog).toHaveClass('ra-sheet-in', 'motion-reduce:animate-none');
  });

  it('moves focus inside, closes with Escape and returns focus to the opener', () => {
    render(<Host />, { wrapper });
    const opener = screen.getByRole('button', { name: 'Abrir' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Crear' });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes with the close button, the scrim and after choosing an action', () => {
    render(<Host />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    fireEvent.click(screen.getByRole('link', { name: /Nueva ruta/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('explore tabs', () => {
  it('reads ?tab= with meetups as the default and builds tab URLs', () => {
    expect(readExploreTab(null)).toBe('meetups');
    expect(readExploreTab('people')).toBe('people');
    expect(readExploreTab('nope')).toBe('meetups');
    expect(exploreTabPath('es', 'meetups')).toBe('/es/private/explore');
    expect(exploreTabPath('en', 'routes')).toBe('/en/private/explore?tab=routes');
  });
});

describe('ExploreView', () => {
  const lastPath = () => String(api.mock.calls.at(-1)?.[0] ?? '');

  it('shows Citas · Rutas · Grupos · Gente and the upcoming meetups by default', async () => {
    render(<ExploreView />, { wrapper });
    expect(screen.getByRole('heading', { level: 1, name: 'Explorar' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: es.explore.tabsLabel });
    const links = within(tabs).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Citas', 'Rutas', 'Grupos', 'Gente']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/es/private/explore',
      '/es/private/explore?tab=routes',
      '/es/private/explore?tab=groups',
      '/es/private/explore?tab=people',
    ]);
    expect(within(tabs).getByRole('link', { name: 'Citas' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('explore-meetups')).toBeInTheDocument();
    await waitFor(() => expect(lastPath()).toMatch(/^\/api\/private\/meetups/));
  });

  it.each([
    ['routes', 'Rutas', /^\/api\/private\/routes/],
    ['groups', 'Grupos', /^\/api\/private\/groups/],
    ['people', 'Gente', /^\/api\/private\/users/],
  ])('renders the %s tab body from ?tab=', async (tab, label, path) => {
    nav.search = `tab=${tab}`;
    render(<ExploreView />, { wrapper });
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Citas' })).not.toHaveAttribute('aria-current');
    expect(screen.getByTestId(`explore-${tab}`)).toBeInTheDocument();
    await waitFor(() => expect(lastPath()).toMatch(path));
  });
});

describe('Settings page', () => {
  it('groups account, appearance, notifications, privacy, contacts and data, and signs out', () => {
    nav.pathname = '/es/private/settings';
    render(<SettingsPage />, { wrapper });
    expect(screen.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Cuenta',
      'Apariencia',
      'Notificaciones',
      'Privacidad',
      'Contactos',
      'Datos y cuenta',
    ]);
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/es/private/settings/profile',
      '/es/private/settings/notifications',
      '/es/private/settings/privacy',
      '/es/private/contacts',
      '/es/private/contacts?tab=blocked',
      '/es/private/settings/delete-account',
    ]);
    // Email read-only, language as a select with the current one.
    const account = screen.getByRole('region', { name: 'Cuenta' });
    expect(within(account).getByText('ana@example.com')).toBeInTheDocument();
    expect(within(account).getByRole('combobox', { name: 'Idioma' })).toHaveValue('es');
    expect(screen.getByRole('group', { name: es.theme.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Descargar mis datos/ })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(auth.signOut).toHaveBeenCalledWith('/es');
  });

  it('changes the language at once and moves to the same page in it', async () => {
    nav.pathname = '/es/private/settings';
    api.mockResolvedValueOnce({ ok: true, status: 200, data: { ...profile, locale: 'en' } });
    render(<SettingsPage />, { wrapper });
    fireEvent.change(screen.getByRole('combobox', { name: 'Idioma' }), { target: { value: 'en' } });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/en/private/settings'));
    expect(api).toHaveBeenCalledWith('/api/private/me', { method: 'PATCH', json: { locale: 'en' } });
    expect(auth.setProfile).toHaveBeenCalledWith(expect.objectContaining({ locale: 'en' }));
  });
});
