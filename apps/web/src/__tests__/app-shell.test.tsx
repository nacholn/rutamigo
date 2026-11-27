import { useEffect } from 'react';
import { act, render, screen, within } from '@testing-library/react';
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
  useAuth: () => ({ profile: { name: 'Ana García' }, signOut: vi.fn() }),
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

beforeEach(() => {
  nav.pathname = '/es/private';
});

describe('BottomTabBar', () => {
  it('lists the five sections and marks only the current one with aria-current', () => {
    nav.pathname = '/es/private/meetups/123';
    render(withIntl(<BottomTabBar />));
    const bar = screen.getByRole('navigation', { name: 'Navegación principal' });
    const links = within(bar).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Explorar', 'Citas', 'Grupos', 'Chat', 'Perfil']);
    expect(within(bar).getByRole('link', { name: 'Citas' })).toHaveAttribute('aria-current', 'page');
    expect(within(bar).getByRole('link', { name: 'Citas' })).toHaveAttribute('href', '/es/private/meetups');
    // Explore is exact: not active on nested pages.
    expect(within(bar).getByRole('link', { name: 'Explorar' })).not.toHaveAttribute('aria-current');
  });

  it('marks Explore on /private', () => {
    render(withIntl(<BottomTabBar />));
    expect(screen.getByRole('link', { name: 'Explorar' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows badges from ShellBadgesContext, capped at 9+, with an accessible count', () => {
    const value = { chat: 3, friendRequests: 12 };
    render(
      withIntl(
        <ShellBadgesProvider>
          <Badges value={value} />
          <BottomTabBar />
        </ShellBadgesProvider>
      )
    );
    const badges = screen.getAllByTestId('nav-badge').map((b) => b.textContent);
    expect(badges).toEqual(['3', '9+']);
    expect(screen.getByRole('link', { name: /^Chat.*3 sin leer$/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Perfil.*9\+ sin leer$/ })).toBeInTheDocument();
  });

  it('shows no badge when counters are 0', () => {
    render(withIntl(<BottomTabBar />));
    expect(screen.queryByTestId('nav-badge')).not.toBeInTheDocument();
  });
});

describe('PrivateHeader', () => {
  it('has a notifications bell with its badge', () => {
    const value = { notifications: 4 };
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
