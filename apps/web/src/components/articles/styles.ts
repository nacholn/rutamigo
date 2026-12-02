import { cn } from '@rutamigo/ui';

/**
 * Button looks for the server-rendered article pages (components/ui/form is a client module, so
 * its buttonClass cannot be called on the server). Same shape as buttonClass.
 */
const base =
  'press inline-flex h-11 items-center justify-center gap-2 rounded-lg px-5 text-base font-bold [&_svg]:size-5';

export const linkButton = {
  outline: cn(base, 'border border-input bg-card text-foreground hover:bg-muted'),
  sun: cn(base, 'bg-sun text-ink hover:brightness-95'),
  onInk: cn(base, 'text-paper hover:bg-paper/10'),
};
