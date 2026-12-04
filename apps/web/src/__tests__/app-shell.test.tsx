import { useEffect } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { BottomTabBar } from '@/components/layout/BottomTabBar';
import { PrivateHeader } from '@/components/layout/PrivateHeader';
import { ShellFrame } from '@/components/layout/PrivateShell';
import { PageSubfooter, PageSubheader, ShellSlotsProvider } from '@/components/layout/ShellSlots';
import { ShellBadgesProvider, useShellBadges, type ShellBadges } from '@/contexts/ShellBadgesContext';

const nav = vi.hoisted(() => ({ pathname: '/es/private' }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    profile: { userId: 'u-ana', name: 'Ana García', avatarPathBase: null, sports: [{ sport: 'trail' }] },
    signOut: vi.fn(),
  }),
}));

const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es}>
    {ui}
  </NextIntlClientProvider>
);

function Badges({ value }: { value: Partial<ShellBadges> }) {
  const { setBadges } = useShellBadges();
  useEffect(() => setBadges(value), [setBadges, value]);
  return null;
}

/** A tab's text without the You avatar's initials (decorative, aria-hidden). */
const label = (link: HTMLElement) => (link.textContent ?? '').replace(/^AG/, '');

beforeEach(() => {
  nav.pathname = '/es/private';
});

describe('BottomTabBar', () => {
  it('has Home, Explore, a raised Create button, Groups and You, with aria-current on the active one', () => {
    nav.pathname = '/es/private/groups/trail-norte';
    render(withIntl(<BottomTabBar />));
    const bar = screen.getByRole('navigation', { name: 'Navegación principal' });
    const links = within(bar).getAllByRole('link');
    expect(links.map(label)).toEqual(['Inicio', 'Explorar', 'Grupos', 'Tú']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/es/private',
      '/es/private/explore',
      '/es/private/groups',
      '/es/private/profile',
    ]);
    expect(within(bar).getByRole('link', { name: 'Grupos' })).toHaveAttribute('aria-current', 'page');
    // Home is exact: not active on nested pages.
    expect(within(bar).getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
    // The (+) sits in the middle column and is a dialog trigger, not a link.
    const items = within(bar).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    const create = within(items[2]!).getByRole('button', { name: 'Crear' });
    expect(create).toHaveAttribute('aria-haspopup', 'dialog');
    expect(create).toHaveAttribute('aria-expanded', 'false');
  });

  it('marks Home on /private and Explore on its sections', () => {
    const { unmount } = render(withIntl(<BottomTabBar />));
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    unmount();
    nav.pathname = '/es/private/routes/vuelta-al-lago';
    render(withIntl(<BottomTabBar />));
    expect(screen.getByRole('link', { name: 'Explorar' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the user avatar on You, ringed when active', () => {
    nav.pathname = '/es/private/profile';
    render(withIntl(<BottomTabBar />));
    const me = screen.getByRole('link', { name: 'Tú' });
    expect(me).toHaveAttribute('aria-current', 'page');
    const avatar = within(me).getByText('AG');
    expect(avatar).toHaveClass('ring-2', 'ring-primary');
  });

  it('opens the create sheet from the (+)', () => {
    render(withIntl(<BottomTabBar />));
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
    const dialog = screen.getByRole('dialog', { name: 'Crear' });
    expect(within(dialog).getByRole('link', { name: /Nueva cita/ })).toHaveAttribute('href', '/es/private/meetups/new');
    expect(screen.getByRole('button', { name: 'Crear', expanded: true })).toBeInTheDocument();
  });

  it('shows the friend-request badge on You, capped at 9+, with an accessible count', () => {
    const value = { chat: 3, friendRequests: 12 };
    render(
      withIntl(
        <ShellBadgesProvider>
          <Badges value={value} />
          <BottomTabBar />
        </ShellBadgesProvider>
      )
    );
    // Chat left the bar: only the You badge is here.
    const badges = screen.getAllByTestId('nav-badge').map((b) => b.textContent);
    expect(badges).toEqual(['9+']);
    expect(screen.getByRole('link', { name: /^Tú.*9\+ sin leer$/ })).toBeInTheDocument();
  });

  it('shows no badge when counters are 0', () => {
    render(withIntl(<BottomTabBar />));
    expect(screen.queryByTestId('nav-badge')).not.toBeInTheDocument();
  });
});

describe('PrivateHeader', () => {
  it('has Chat and the notifications bell with their badges', () => {
    const value = { notifications: 4, chat: 2 };
    render(
      withIntl(
        <ShellBadgesProvider>
          <Badges value={value} />
          <PrivateHeader />
        </ShellBadgesProvider>
      )
    );
    const bell = screen.getByRole('link', { name: /Notificaciones/ });
    expect(bell).toHaveAttribute('href', '/es/private/notifications');
    expect(within(bell).getByTestId('nav-badge')).toHaveTextContent('4');
    const chat = screen.getByRole('link', { name: /^Chat/ });
    expect(chat).toHaveAttribute('href', '/es/private/chat');
    expect(within(chat).getByTestId('nav-badge')).toHaveTextContent('2');
    expect(screen.queryByRole('link', { name: 'Ajustes' })).not.toBeInTheDocument();
  });

  it('lists Home, Explore, Groups and You in the desktop nav, You linking to the profile', () => {
    render(withIntl(<PrivateHeader />));
    const desktop = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(desktop).getAllByRole('link').map(label)).toEqual(['Inicio', 'Explorar', 'Grupos', 'Tú']);
    expect(within(desktop).getByRole('link', { name: 'Tú' })).toHaveAttribute('href', '/es/private/profile');
    expect(within(desktop).getByRole('button', { name: 'Crear' })).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('on the You tab shows (+) create and the settings cog', () => {
    nav.pathname = '/es/private/profile';
    render(withIntl(<PrivateHeader />));
    expect(screen.getByRole('link', { name: 'Ajustes' })).toHaveAttribute('href', '/es/private/settings');
    const creates = screen.getAllByRole('button', { name: 'Crear' });
    // Desktop nav button + the mobile (+) in the actions.
    expect(creates).toHaveLength(2);
    fireEvent.click(creates[1]!);
    expect(screen.getByRole('dialog', { name: 'Crear' })).toBeInTheDocument();
  });
});

describe('shell slots', () => {
  function Page({ withFooter }: { withFooter: boolean }) {
    return (
      <>
        <p>Contenido</p>
        {withFooter && (
          <PageSubfooter>
            <button type="button">Guardar</button>
          </PageSubfooter>
        )}
      </>
    );
  }

  const renderShell = (ui: React.ReactNode) =>
    render(
      withIntl(
        <ShellBadgesProvider>
          <ShellSlotsProvider>
            <ShellFrame>{ui}</ShellFrame>
          </ShellSlotsProvider>
        </ShellBadgesProvider>
      )
    );

  it('portals the page subfooter into the shell slot and flags the shell', async () => {
    const { container } = renderShell(<Page withFooter />);
    const slot = container.querySelector('[data-ra-slot="subfooter"]') as HTMLElement;
    await act(async () => {});
    expect(within(slot).getByRole('button', { name: 'Guardar' })).toBeInTheDocument();
    expect(slot).not.toHaveAttribute('hidden');
    expect(container.querySelector('main')).not.toContainElement(screen.getByRole('button', { name: 'Guardar' }));
    expect(container.querySelector('[data-ra-shell]')).toHaveAttribute('data-ra-subfooter');
  });

  it('keeps the slot hidden and the shell unflagged without a subfooter', () => {
    const { container } = renderShell(<Page withFooter={false} />);
    expect(container.querySelector('[data-ra-slot="subfooter"]')).toHaveAttribute('hidden');
    expect(container.querySelector('[data-ra-shell]')).not.toHaveAttribute('data-ra-subfooter');
  });

  it('flags the subheader and drops the flags when the page unmounts', async () => {
    const { container, rerender } = renderShell(
      <PageSubheader>
        <span>Detalle</span>
      </PageSubheader>
    );
    await act(async () => {});
    const shell = container.querySelector('[data-ra-shell]');
    expect(shell).toHaveAttribute('data-ra-subheader');
    expect(within(container.querySelector('[data-ra-slot="subheader"]') as HTMLElement).getByText('Detalle')).toBeInTheDocument();

    rerender(
      withIntl(
        <ShellBadgesProvider>
          <ShellSlotsProvider>
            <ShellFrame>
              <p>Otra</p>
            </ShellFrame>
          </ShellSlotsProvider>
        </ShellBadgesProvider>
      )
    );
    expect(container.querySelector('[data-ra-shell]')).not.toHaveAttribute('data-ra-subheader');
  });

  it('renders slot content in place outside a shell (onboarding)', () => {
    render(
      <PageSubfooter>
        <button type="button">Siguiente</button>
      </PageSubfooter>
    );
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeInTheDocument();
  });
});
