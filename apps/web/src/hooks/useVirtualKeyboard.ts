'use client';

import { useEffect } from 'react';
import { KEYBOARD_OPEN_CLASS, isVirtualKeyboardOpen } from '@/lib/keyboard';

/**
 * Toggles `html.ra-keyboard-open` while the on-screen keyboard is up, so the tab bar hides
 * and the subfooter drops to the bottom edge (theme.css). No-op without visualViewport.
 */
export function useVirtualKeyboard(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () =>
      root.classList.toggle(
        KEYBOARD_OPEN_CLASS,
        isVirtualKeyboardOpen(window.innerHeight, viewport.height, document.activeElement)
      );
    // focusout fires before the next element gets focus: wait a tick.
    let timer: number | undefined;
    const deferred = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 50);
    };

    viewport.addEventListener('resize', update);
    document.addEventListener('focusin', deferred);
    document.addEventListener('focusout', deferred);
    return () => {
      window.clearTimeout(timer);
      viewport.removeEventListener('resize', update);
      document.removeEventListener('focusin', deferred);
      document.removeEventListener('focusout', deferred);
      root.classList.remove(KEYBOARD_OPEN_CLASS);
    };
  }, []);
}
