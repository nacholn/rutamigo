import { KEYBOARD_OPEN_CLASS } from '@/lib/keyboard';

/**
 * Native keyboard state for the Capacitor app (docs/deployment/FEATURE_NATIVE_APPS.md).
 *
 * On iOS the WebView container ends above the keyboard (SceneDelegate.swift of the native
 * project), so `dvh` layouts fit without per-screen code, but visualViewport no longer shrinks
 * and useVirtualKeyboard cannot tell. The plugin events toggle the same `html.ra-keyboard-open`
 * class instead, so theme.css hides the tab bar exactly as on the web.
 */
export async function registerNativeKeyboard(root: HTMLElement = document.documentElement): Promise<() => void> {
  const { Keyboard } = await import('@capacitor/keyboard');
  const handles = await Promise.all([
    Keyboard.addListener('keyboardWillShow', () => root.classList.add(KEYBOARD_OPEN_CLASS)),
    Keyboard.addListener('keyboardWillHide', () => root.classList.remove(KEYBOARD_OPEN_CLASS)),
  ]);
  return () => {
    handles.forEach((handle) => handle.remove());
    root.classList.remove(KEYBOARD_OPEN_CLASS);
  };
}
