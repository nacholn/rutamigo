'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/** Unread counters shown on the tab bar, the desktop nav and the header bell. */
export interface ShellBadges {
  chat: number;
  friendRequests: number;
  notifications: number;
}

export const EMPTY_BADGES: ShellBadges = { chat: 0, friendRequests: 0, notifications: 0 };

interface ShellBadgesValue {
  badges: ShellBadges;
  /** Merges the given counters (e.g. from a realtime event). */
  setBadges: (patch: Partial<ShellBadges>) => void;
}

const ShellBadgesContext = createContext<ShellBadgesValue | null>(null);

/**
 * Holds the shell's badge counters. Everything is 0 until something feeds it (the realtime
 * block will); pages and hooks call `setBadges({ chat: 3 })`.
 */
export function ShellBadgesProvider({
  initial = EMPTY_BADGES,
  children,
}: {
  initial?: Partial<ShellBadges>;
  children: ReactNode;
}) {
  const [badges, setState] = useState<ShellBadges>({ ...EMPTY_BADGES, ...initial });
  const setBadges = useCallback((patch: Partial<ShellBadges>) => {
    setState((current) => ({ ...current, ...patch }));
  }, []);
  const value = useMemo(() => ({ badges, setBadges }), [badges, setBadges]);
  return <ShellBadgesContext.Provider value={value}>{children}</ShellBadgesContext.Provider>;
}

const NOOP_VALUE: ShellBadgesValue = { badges: EMPTY_BADGES, setBadges: () => {} };

/** The counters and their setter. Outside the provider every counter is 0. */
export function useShellBadges(): ShellBadgesValue {
  return useContext(ShellBadgesContext) ?? NOOP_VALUE;
}
