/**
 * @rutamigo/ui
 *
 * Shared UI pieces for the web and the admin panel: brand (logo, sport badge), dialogs,
 * toasts and the `cn` helper. Styles are Tailwind classes resolved against theme.css tokens.
 */

export { Logo, LogoMark, LOGO_LANES } from './logo';
export { SportBadge } from './sport-badge';
export type { SportTone } from './sport-badge';

export { ConfirmDialog } from './confirm-dialog';
export type { ConfirmDialogProps } from './confirm-dialog';

export { InfoDialog } from './info-dialog';
export type { InfoDialogProps } from './info-dialog';

export { toast, Toaster, sonnerToast } from './toast';

export { cn } from './utils';
