/**
 * Light haptic feedback (DESIGN_SYSTEM.md, "Preparado para Capacitor"). On the web it uses
 * `navigator.vibrate` where it exists (Android browsers); iOS Safari has none and stays silent.
 * The Capacitor app will route this to `@capacitor/haptics` through `setHapticsDriver`.
 * Use it only for: send, react, a swipe crossing its threshold, opening a long-press menu.
 */
export type HapticKind = 'light' | 'medium' | 'success';

const PATTERNS: Record<HapticKind, number | number[]> = {
  light: 8,
  medium: 16,
  success: [10, 40, 14],
};

type Driver = (kind: HapticKind) => void;

let driver: Driver | null = null;

/** Native shells plug their own implementation in (null restores the web one). */
export function setHapticsDriver(next: Driver | null): void {
  driver = next;
}

export function haptic(kind: HapticKind = 'light'): void {
  try {
    if (driver) {
      driver(kind);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(PATTERNS[kind]);
  } catch {
    // Feedback is a nicety: never break an action because of it.
  }
}
