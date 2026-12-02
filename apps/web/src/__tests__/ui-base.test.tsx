import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bell } from 'lucide-react';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { IconButton } from '@/components/ui/IconButton';
import { SwipeRow } from '@/components/ui/SwipeRow';
import { haptic, setHapticsDriver } from '@/lib/haptics';
import { matchesSearch } from '@/lib/chat';
import { useState } from 'react';

/** Makes `(pointer: coarse)` (and any query containing `match`) match. */
function mockMatchMedia(match: string | null) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: match !== null && query.includes(match),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  setHapticsDriver(null);
});

function touch(el: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y = 100) {
  fireEvent[type](el, { pointerType: 'touch', pointerId: 1, clientX: x, clientY: y, isPrimary: true });
}

describe('IconButton', () => {
  it('names the icon button from its label and keeps the icon decorative', () => {
    render(<IconButton label="Silenciar" icon={<Bell />} variant="sun" />);
    const button = screen.getByRole('button', { name: 'Silenciar' });
    expect(button).toHaveAttribute('title', 'Silenciar');
    expect(button).toHaveClass('press', 'size-11', 'bg-sun', 'text-ink');
    expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('haptic', () => {
  it('uses the native driver when one is set and never throws without vibrate', () => {
    const driver = vi.fn();
    setHapticsDriver(driver);
    haptic('success');
    expect(driver).toHaveBeenCalledWith('success');
    setHapticsDriver(null);
    expect(() => haptic('light')).not.toThrow();
  });
});

describe('matchesSearch', () => {
  it('ignores case and accents and needs every word', () => {
    expect(matchesSearch('Ángela Ruiz', 'angela')).toBe(true);
    expect(matchesSearch('Trail del Norte', 'norte trail')).toBe(true);
    expect(matchesSearch('Trail del Norte', 'sur')).toBe(false);
    expect(matchesSearch('Cualquiera', '   ')).toBe(true);
  });
});

function MenuHarness({ onPick, onToggle }: { onPick: () => void; onToggle: (pressed: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <ActionMenu
      open={open}
      onOpenChange={setOpen}
      title="Opciones"
      items={[
        { key: 'a', label: 'Responder', onSelect: onPick },
        { key: 'b', label: 'Eliminar', onSelect: vi.fn(), destructive: true },
      ]}
      toggles={[{ key: '🔥', label: 'Reaccionar con 🔥', content: '🔥', pressed: false, onToggle }]}
      togglesLabel="Reaccionar"
      closeLabel="Cerrar"
      data-testid="menu"
      trigger={
        <button type="button" onClick={() => setOpen((v) => !v)}>
          Más
        </button>
      }
    />
  );
}

describe('ActionMenu', () => {
  it('is a dropdown menu with a fine pointer: menu items, toggles, destructive last', async () => {
    restore = mockMatchMedia(null);
    const onPick = vi.fn();
    const onToggle = vi.fn();
    render(<MenuHarness onPick={onPick} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Más' }));
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveAttribute('data-testid', 'menu');
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Responder', 'Eliminar']);
    expect(items[1]).toHaveClass('text-destructive');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reaccionar con 🔥' }));
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('runs an item and closes', async () => {
    restore = mockMatchMedia(null);
    const onPick = vi.fn();
    render(<MenuHarness onPick={onPick} onToggle={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Más' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Responder' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('is a bottom sheet on touch, with pressed toggles and a close button', async () => {
    restore = mockMatchMedia('coarse');
    const onPick = vi.fn();
    render(<MenuHarness onPick={onPick} onToggle={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Más' }));
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveAttribute('data-testid', 'menu');
    expect(screen.getByRole('button', { name: 'Reaccionar con 🔥' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});

describe('SwipeRow', () => {
  const setup = () => {
    const start = vi.fn();
    const end = vi.fn();
    render(
      <SwipeRow
        start={{ label: 'Leído', icon: <Bell />, tone: 'bg-secondary', onTrigger: start }}
        end={{ label: 'Silenciar', icon: <Bell />, tone: 'bg-muted', onTrigger: end }}
      >
        <span>Fila</span>
      </SwipeRow>
    );
    const surface = screen.getByText('Fila').parentElement!;
    return { start, end, surface };
  };

  it('triggers the start action past 30 % to the right, with a haptic tick', () => {
    const driver = vi.fn();
    setHapticsDriver(driver);
    const { start, end, surface } = setup();
    touch(surface, 'pointerDown', 10);
    touch(surface, 'pointerMove', 40);
    touch(surface, 'pointerMove', 130);
    expect(screen.getByText('Leído')).toBeInTheDocument();
    touch(surface, 'pointerUp', 130);
    expect(start).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
    expect(driver).toHaveBeenCalledWith('light');
  });

  it('springs back without acting below the threshold and swallows the click', () => {
    const { start, end, surface } = setup();
    touch(surface, 'pointerDown', 200);
    touch(surface, 'pointerMove', 170);
    touch(surface, 'pointerUp', 170);
    expect(start).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => {
      screen.getByText('Fila').dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
  });

  it('gives vertical movement back to the scroll and ignores the mouse', () => {
    const { start, end, surface } = setup();
    touch(surface, 'pointerDown', 10, 100);
    touch(surface, 'pointerMove', 14, 160);
    touch(surface, 'pointerMove', 200, 170);
    touch(surface, 'pointerUp', 200, 170);
    fireEvent.pointerDown(surface, { pointerType: 'mouse', pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(surface, { pointerType: 'mouse', pointerId: 2, clientX: 300, clientY: 10 });
    fireEvent.pointerUp(surface, { pointerType: 'mouse', pointerId: 2, clientX: 300, clientY: 10 });
    expect(start).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });
});
