import Link from 'next/link';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { CalendarDays, Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ListCardAction, ListCardShell } from '@/components/ui/ListCardShell';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';

const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es}>
    {ui}
  </NextIntlClientProvider>
);

describe('ListEmptyState', () => {
  it('shows a heading, the help line and the action', () => {
    render(
      <ListEmptyState
        icon={<CalendarDays />}
        title="Aún no hay citas"
        body="Crea la primera."
        action={<button type="button">Crear cita</button>}
      />
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Aún no hay citas' })).toBeInTheDocument();
    expect(screen.getByText('Crea la primera.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear cita' })).toBeInTheDocument();
  });

  it('can use an h3 and works without body or action', () => {
    render(<ListEmptyState icon={<CalendarDays />} title="Nada" headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Nada' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('ListGrid', () => {
  it('renders children as list items and a "load more" fallback', () => {
    const onLoadMore = vi.fn();
    render(
      withIntl(
        <ListGrid label="Citas" hasMore onLoadMore={onLoadMore}>
          <span key="a">A</span>
          <span key="b">B</span>
        </ListGrid>
      )
    );
    const list = screen.getByRole('list', { name: 'Citas' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByTestId('list-sentinel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(onLoadMore).toHaveBeenCalled();
  });

  it('shows no load more without more pages', () => {
    render(withIntl(<ListGrid hasMore={false} onLoadMore={vi.fn()}>{[]}</ListGrid>));
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('replaces load more with an inline retry after an error', () => {
    const onRetry = vi.fn();
    render(
      withIntl(
        <ListGrid hasMore onLoadMore={vi.fn()} loadMoreError="network" onRetry={onRetry}>
          <span>A</span>
        </ListGrid>
      )
    );
    expect(screen.getByRole('alert')).toHaveTextContent('No hemos podido cargar más resultados.');
    expect(screen.queryByTestId('list-sentinel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('ListErrorState and ListSkeleton', () => {
  it('offers a retry', () => {
    const onRetry = vi.fn();
    render(withIntl(<ListErrorState onRetry={onRetry} />));
    expect(screen.getByRole('heading', { name: 'No hemos podido cargar la lista' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('announces loading', () => {
    render(withIntl(<ListSkeleton count={3} />));
    expect(screen.getByRole('status')).toHaveTextContent('Cargando');
  });
});

describe('ListCardShell', () => {
  it('links the card and keeps the action outside the link', () => {
    const onJoin = vi.fn();
    render(
      <ListCardShell
        href="/es/private/meetups/1"
        title="Subida al Galiñeiro"
        thumbnail={<CalendarDays />}
        meta={<span>Sábado</span>}
        subtitle="Gondomar"
        action={<ListCardAction label="Apuntarme" icon={<Plus />} onClick={onJoin} />}
      />
    );
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/es/private/meetups/1');
    expect(within(link).getByRole('heading', { name: 'Subida al Galiñeiro' })).toBeInTheDocument();
    const action = screen.getByRole('button', { name: 'Apuntarme' });
    expect(link).not.toContainElement(action);
    fireEvent.click(action);
    expect(onJoin).toHaveBeenCalled();
  });

  it('stretches the link under an interactive footer', () => {
    render(
      <ListCardShell href="/es/private/groups/1" title="Trail Vigo" footer={<Link href="/es/private/users/2">Ana</Link>} />
    );
    const cardLink = screen.getByRole('link', { name: 'Trail Vigo' });
    const footerLink = screen.getByRole('link', { name: 'Ana' });
    expect(cardLink).not.toContainElement(footerLink);
  });
});
