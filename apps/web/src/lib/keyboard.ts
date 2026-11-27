/** How much shorter than the window the visual viewport must be to mean "keyboard up". */
export const KEYBOARD_MIN_HEIGHT_PX = 150;

/** Class set on <html> while the on-screen keyboard is open (see theme.css). */
export const KEYBOARD_OPEN_CLASS = 'ra-keyboard-open';

const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Whether focusing this element brings up a virtual keyboard. */
export function isTextEntry(element: Element | null): boolean {
  if (!element) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) {
    return !NON_TEXT_INPUTS.has(element.type) && !element.readOnly && !element.disabled;
  }
  return element instanceof HTMLElement && element.isContentEditable;
}

/**
 * visualViewport heuristic: the keyboard is open when a text field has focus and the visible
 * viewport is clearly shorter than the layout viewport (pinch-zoom alone does not count,
 * because it needs a focused text field too).
 */
export function isVirtualKeyboardOpen(
  windowHeight: number,
  viewportHeight: number,
  focused: Element | null
): boolean {
  return isTextEntry(focused) && windowHeight - viewportHeight > KEYBOARD_MIN_HEIGHT_PX;
}
