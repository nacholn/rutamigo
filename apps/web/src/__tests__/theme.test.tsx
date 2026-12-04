import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeSelector } from '@/components/settings/ThemeSelector';
import { ThemeProvider, useTheme } from '@/contexts/ThemeContext';
import { THEME_COLORS, THEME_COLOR_DARK, THEME_COLOR_LIGHT } from '@/lib/seo';
import {
  THEME_COOKIE_MAX_AGE,
  THEME_INIT_SCRIPT,
  applyTheme,
  isThemeMode,
  parseThemeMode,
  readThemeCookie,
  resolveTheme,
  themeCookieString,
} from '@/lib/theme';
import messages from '@/messages/es.json';

type Listener = (e: { matches: boolean }) => void;

/** A controllable `(prefers-color-scheme: dark)`. */
function mockDarkScheme(initial: boolean) {
  const original = window.matchMedia;
  let matches = initial;
  const listeners = new Set<Listener>();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('dark') ? matches : false;
    },
    media: query,
    onchange: null,
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return {
    set(next: boolean) {
      matches = next;
      listeners.forEach((l) => l({ matches: next }));
    },
    listeners,
    restore() {
      window.matchMedia = original;
    },
  };
}

function clearCookie() {
  document.cookie = 'ra_theme=; Max-Age=0; Path=/';
}

function resetDom() {
  document.documentElement.classList.remove('dark');
  document.documentElement.style.colorScheme = '';
  document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
}

let scheme: ReturnType<typeof mockDarkScheme>;
beforeEach(() => {
  clearCookie();
  window.localStorage.clear();
  resetDom();
  scheme = mockDarkScheme(false);
});
afterEach(() => {
  scheme.restore();
});

describe('theme helpers', () => {
  it('parses the mode, falling back to system', () => {
    expect(parseThemeMode('dark')).toBe('dark');
    expect(parseThemeMode('light')).toBe('light');
    expect(parseThemeMode('system')).toBe('system');
    expect(parseThemeMode('blue')).toBe('system');
    expect(parseThemeMode(null)).toBe('system');
    expect(parseThemeMode(undefined)).toBe('system');
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode(1)).toBe(false);
  });

  it('resolves system from the device preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('reads ra_theme from a cookie header', () => {
    expect(readThemeCookie('a=1; ra_theme=dark; b=2')).toBe('dark');
    expect(readThemeCookie('ra_theme=light')).toBe('light');
    expect(readThemeCookie('other_ra_theme=dark')).toBeNull();
    expect(readThemeCookie('')).toBeNull();
    expect(readThemeCookie(null)).toBeNull();
  });

  it('writes a one-year, site-wide, SameSite=Lax cookie', () => {
    expect(THEME_COOKIE_MAX_AGE).toBe(31536000);
    expect(themeCookieString('dark')).toBe('ra_theme=dark; Max-Age=31536000; Path=/; SameSite=Lax');
  });

  it('applies the class, color-scheme and theme-color', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = THEME_COLOR_LIGHT;
    document.head.appendChild(meta);

    applyTheme('dark', 'dark');
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(meta.content).toBe(THEME_COLOR_DARK);

    applyTheme('light', 'system');
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement.style.colorScheme).toBe('light');
    // System mode restores the media-query value.
    expect(meta.content).toBe(THEME_COLOR_LIGHT);
  });

  it('exposes Paper / Ink as media-query theme colours', () => {
    expect(THEME_COLORS).toEqual([
      { media: '(prefers-color-scheme: light)', color: '#FFF9F4' },
      { media: '(prefers-color-scheme: dark)', color: '#1B1035' },
    ]);
  });

  describe('init script', () => {
    const run = () => new Function(THEME_INIT_SCRIPT)();

    it('follows the device when there is no preference', () => {
      scheme.set(true);
      run();
      expect(document.documentElement).toHaveClass('dark');
    });

    it('honours a light cookie on a dark device', () => {
      scheme.set(true);
      document.cookie = 'ra_theme=light; Path=/';
      run();
      expect(document.documentElement).not.toHaveClass('dark');
    });

    it('falls back to the localStorage mirror', () => {
      window.localStorage.setItem('ra_theme', 'dark');
      run();
      expect(document.documentElement).toHaveClass('dark');
    });
  });
});

function Probe() {
  const { mode, resolved, setMode } = useTheme();
  return (
    <div>
      <span data-testid="mode">{mode}</span>
      <span data-testid="resolved">{resolved}</span>
      <button type="button" onClick={() => setMode('dark')}>
        dark
      </button>
      <button type="button" onClick={() => setMode('system')}>
        system
      </button>
    </div>
  );
}

describe('ThemeContext', () => {
  it('defaults to system and follows device changes', async () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.getByTestId('resolved')).toHaveTextContent('light'));
    expect(screen.getByTestId('mode')).toHaveTextContent('system');

    act(() => scheme.set(true));
    expect(screen.getByTestId('resolved')).toHaveTextContent('dark');
    expect(document.documentElement).toHaveClass('dark');
  });

  it('reads the saved cookie on mount', async () => {
    document.cookie = 'ra_theme=dark; Path=/';
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('dark'));
    expect(screen.getByTestId('resolved')).toHaveTextContent('dark');
    expect(document.documentElement).toHaveClass('dark');
  });

  it('setMode stores cookie + localStorage, toggles the class and stops following the device', async () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    await waitFor(() => expect(scheme.listeners.size).toBe(1));
    fireEvent.click(screen.getByRole('button', { name: 'dark' }));

    expect(document.cookie).toContain('ra_theme=dark');
    expect(window.localStorage.getItem('ra_theme')).toBe('dark');
    expect(document.documentElement).toHaveClass('dark');
    expect(screen.getByTestId('resolved')).toHaveTextContent('dark');
    expect(scheme.listeners.size).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'system' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(scheme.listeners.size).toBe(1);
  });

  it('useTheme outside the provider throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(/ThemeProvider/);
    spy.mockRestore();
  });
});

describe('ThemeSelector', () => {
  function renderSelector() {
    return render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <ThemeProvider>
          <ThemeSelector />
        </ThemeProvider>
      </NextIntlClientProvider>
    );
  }

  it('shows three labelled radios with System checked by default', async () => {
    renderSelector();
    expect(screen.getByRole('group', { name: 'Apariencia' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sistema' })).toBeChecked());
    expect(screen.getByRole('radio', { name: 'Claro' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Oscuro' })).not.toBeChecked();
  });

  it('switches the theme when a card is picked', async () => {
    renderSelector();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sistema' })).toBeChecked());
    fireEvent.click(screen.getByRole('radio', { name: 'Oscuro' }));
    expect(screen.getByRole('radio', { name: 'Oscuro' })).toBeChecked();
    expect(document.documentElement).toHaveClass('dark');
    expect(document.cookie).toContain('ra_theme=dark');

    fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(window.localStorage.getItem('ra_theme')).toBe('light');
  });
});
