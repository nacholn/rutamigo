import { REALTIME_DEFAULT_PORT, type BadgeUpdatePayload } from '@rutamigo/config';
import type { ShellBadges } from '@/contexts/ShellBadgesContext';

/**
 * Where the realtime service lives. NEXT_PUBLIC_REALTIME_URL wins; otherwise in production the
 * API host (Traefik routes its /socket.io to apps/realtime) and in development localhost:3003.
 */
export function realtimeUrl(
  env: { realtimeUrl?: string; apiUrl?: string; nodeEnv?: string } = {
    realtimeUrl: process.env.NEXT_PUBLIC_REALTIME_URL,
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
    nodeEnv: process.env.NODE_ENV,
  }
): string {
  if (env.realtimeUrl) return env.realtimeUrl.replace(/\/$/, '');
  if (env.nodeEnv === 'production' && env.apiUrl) return env.apiUrl.replace(/\/$/, '');
  return `http://localhost:${REALTIME_DEFAULT_PORT}`;
}

/** Randomized exponential backoff for manual reconnects: 1 s, 2 s, 4 s… up to 30 s, ±50 %. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(30_000, 1000 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.5 + random()));
}

/** Keeps only valid counters from a badge:update payload. */
export function badgePatch(payload: BadgeUpdatePayload): Partial<ShellBadges> {
  const patch: Partial<ShellBadges> = {};
  for (const key of ['notifications', 'friendRequests', 'chat'] as const) {
    const value = payload?.[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) patch[key] = value;
  }
  return patch;
}

/**
 * Friends online right now, fed by presence:snapshot (replaces) and presence:update (one
 * friend). A tiny external store so a change re-renders only its readers (usePresence),
 * not everything under the provider.
 */
export class PresenceStore {
  private online = new Set<string>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  isOnline = (userId: string): boolean => this.online.has(userId);

  reset(userIds: readonly string[]): void {
    this.online = new Set(userIds.filter((id) => typeof id === 'string'));
    this.emit();
  }

  set(userId: string, online: boolean): void {
    if (this.online.has(userId) === online) return;
    if (online) this.online.add(userId);
    else this.online.delete(userId);
    this.emit();
  }

  clear(): void {
    if (this.online.size === 0) return;
    this.online = new Set();
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
