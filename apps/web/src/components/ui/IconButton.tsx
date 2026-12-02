'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@rutamigo/ui';

export type IconButtonVariant = 'ghost' | 'sun' | 'primary' | 'outline';

const variants: Record<IconButtonVariant, string> = {
  ghost: 'text-foreground hover:bg-muted',
  // Sun always carries Ink (BRAND.md).
  sun: 'bg-sun text-ink hover:brightness-95',
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
  outline: 'border border-input bg-card text-foreground hover:bg-muted',
};

/** Base classes, for links that must look like an icon button. */
export function iconButtonClass(variant: IconButtonVariant = 'ghost', className?: string): string {
  return cn(
    'press inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5',
    variants[variant],
    className
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** Required: an icon alone has no accessible name. */
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
}

/**
 * The round 44px icon button (UI_PATTERNS.md): pressed state, focus ring from globals.css,
 * `aria-label` + tooltip from `label`. The icon is decorative.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', className, type = 'button', title, ...props },
  ref
) {
  return (
    <button ref={ref} type={type} aria-label={label} title={title ?? label} className={iconButtonClass(variant, className)} {...props}>
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
    </button>
  );
});
