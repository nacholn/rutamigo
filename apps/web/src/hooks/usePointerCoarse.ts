'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(pointer: coarse)';

function media(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
}

/** Touch screen as the main pointer (phones, tablets, the Capacitor app), right now. */
export function isPointerCoarse(): boolean {
  return media()?.matches ?? false;
}

function subscribe(onChange: () => void): () => void {
  const list = media();
  if (!list) return () => undefined;
  list.addEventListener?.('change', onChange);
  return () => list.removeEventListener?.('change', onChange);
}

/**
 * True on touch-first devices: menus open as bottom sheets, Enter breaks the line, gestures
 * replace hover. False on the server and in desktop browsers.
 */
export function usePointerCoarse(): boolean {
  return useSyncExternalStore(subscribe, isPointerCoarse, () => false);
}
