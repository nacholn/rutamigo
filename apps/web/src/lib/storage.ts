/**
 * localStorage / sessionStorage that never throws (private mode, quota, disabled storage, SSR).
 * Keys are prefixed with `ra_` so they never clash with other apps on the same origin.
 * `session: true` uses sessionStorage (drafts that should not outlive the tab).
 */
const PREFIX = 'ra_';

export interface StorageOptions {
  session?: boolean;
}

function storage(session = false): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return session ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function readStorage(key: string, { session = false }: StorageOptions = {}): string | null {
  try {
    return storage(session)?.getItem(PREFIX + key) ?? null;
  } catch {
    return null;
  }
}

/** `null` removes the key. Returns whether it was stored. */
export function writeStorage(key: string, value: string | null, { session = false }: StorageOptions = {}): boolean {
  try {
    const store = storage(session);
    if (!store) return false;
    if (value === null) store.removeItem(PREFIX + key);
    else store.setItem(PREFIX + key, value);
    return true;
  } catch {
    return false;
  }
}
