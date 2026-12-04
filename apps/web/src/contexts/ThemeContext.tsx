'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readStorage, writeStorage } from '@/lib/storage';
import {
  DARK_QUERY,
  DEFAULT_THEME_MODE,
  THEME_STORAGE_KEY,
  applyTheme,
  parseThemeMode,
  prefersDarkScheme,
  readThemeCookie,
  resolveTheme,
  themeCookieString,
  type ResolvedTheme,
  type ThemeMode,
} from '@/lib/theme';

export interface ThemeContextValue {
  /** What the user picked (default `system`). */
  mode: ThemeMode;
  /** What is on screen. */
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** The saved preference: cookie first, then the localStorage mirror. */
function readSavedMode(): ThemeMode {
  if (typeof document === 'undefined') return DEFAULT_THEME_MODE;
  return parseThemeMode(readThemeCookie(document.cookie) ?? readStorage(THEME_STORAGE_KEY));
}

function readResolvedFromDom(): ResolvedTheme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/**
 * Light / dark / system (docs/features/FEATURE_THEME.md). The inline script in the locale
 * layout already applied the class before paint; this keeps it in sync with the user's choice
 * and, in `system` mode, with the device setting.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const [resolved, setResolved] = useState<ResolvedTheme>('light');
  // False until the saved preference is read, so the default never overrides the class the
  // inline script applied.
  const [ready, setReady] = useState(false);

  // Read the saved preference after mount (SSR renders the default).
  useEffect(() => {
    setModeState(readSavedMode());
    setResolved(readResolvedFromDom());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const apply = () => {
      const next = resolveTheme(mode, prefersDarkScheme());
      applyTheme(next, mode);
      setResolved(next);
    };
    apply();
    if (mode !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(DARK_QUERY);
    list.addEventListener?.('change', apply);
    return () => list.removeEventListener?.('change', apply);
  }, [mode, ready]);

  const setMode = useCallback((next: ThemeMode) => {
    try {
      document.cookie = themeCookieString(next);
    } catch {
      // Cookies disabled: localStorage still keeps it.
    }
    writeStorage(THEME_STORAGE_KEY, next);
    setModeState(next);
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
