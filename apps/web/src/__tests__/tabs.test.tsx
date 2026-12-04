import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { Users } from 'lucide-react';
import { Tabs, type TabItem } from '@/components/ui/Tabs';
import messages from '@/messages/es.json';

type Id = 'friends' | 'requests' | 'blocked';

const items: TabItem<Id>[] = [
  { id: 'friends', label: 'Amigos', icon: Users },
  { id: 'requests', label: 'Solicitudes', badge: 3 },
  { id: 'blocked', label: 'Bloqueados', badge: 0 },
];

function renderTabs(props: Partial<React.ComponentProps<typeof Tabs<Id>>> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <Tabs<Id>
        aria-label="Pestañas de contactos"
        items={items}
        active="requests"
        hrefFor={(id) => (id === 'friends' ? '/es/private/contacts' : `/es/private/contacts?tab=${id}`)}
        {...props}
      />
    </NextIntlClientProvider>
  );
}

describe('Tabs', () => {
  it('renders a labelled nav with one link per tab and their hrefs', () => {
    renderTabs();
    const nav = screen.getByRole('navigation', { name: 'Pestañas de contactos' });
    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveAttribute('href', '/es/private/contacts');
    expect(links[1]).toHaveAttribute('href', '/es/private/contacts?tab=requests');
    expect(links[2]).toHaveAttribute('href', '/es/private/contacts?tab=blocked');
  });

  it('marks only the active tab with aria-current="page"', () => {
    renderTabs();
    expect(screen.getByRole('link', { name: /Solicitudes/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Amigos' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Bloqueados' })).not.toHaveAttribute('aria-current');
  });

  it('underline variant (default): 3px primary line on the active tab, muted inactive', () => {
    renderTabs();
    const active = screen.getByRole('link', { name: /Solicitudes/ });
    expect(active).toHaveClass('border-b-[3px]', 'border-primary', 'text-foreground', 'min-h-11');
    expect(screen.getByRole('link', { name: 'Amigos' })).toHaveClass('border-transparent', 'text-muted-foreground');
    expect(screen.getByRole('navigation')).toHaveClass('overflow-x-auto', 'border-b', 'border-border');
  });

  it('pill variant uses dark-safe tokens for the active tab', () => {
    renderTabs({ variant: 'pill', active: 'friends' });
    const active = screen.getByRole('link', { name: 'Amigos' });
    expect(active).toHaveClass('bg-foreground', 'text-background', 'rounded-full');
    expect(active.className).not.toMatch(/bg-ink|text-paper/);
  });

  it('shows the badge (with a screen-reader phrase) only when the count is above 0', () => {
    renderTabs();
    const badges = screen.getAllByTestId('nav-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveTextContent('3');
    expect(within(screen.getByRole('link', { name: /Solicitudes/ })).getByTestId('nav-badge')).toBeInTheDocument();
  });

  it('renders the optional icon as decoration', () => {
    renderTabs();
    const svg = screen.getByRole('link', { name: 'Amigos' }).querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });
});
