'use client';

import type { ReactNode } from 'react';
import { Drawer } from 'vaul';
import { cn } from '@rutamigo/ui';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible name; shown as a heading unless `hideTitle`. */
  title: string;
  hideTitle?: boolean;
  description?: string;
  children: ReactNode;
  className?: string;
  'data-testid'?: string;
}

/**
 * Bottom sheet (UI_PATTERNS.md, "Hojas"): handle, drag down / tap the scrim / Escape to close,
 * focus trapped and returned, above the tab bar (z-dialog), clear of the home indicator.
 * Built on vaul (Radix Dialog underneath).
 */
export function Sheet({ open, onOpenChange, title, hideTitle = false, description, children, className, ...rest }: SheetProps) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-dialog bg-scrim/60" />
        <Drawer.Content
          data-testid={rest['data-testid']}
          className={cn(
            'fixed inset-x-0 bottom-0 z-dialog flex max-h-[90dvh] flex-col rounded-t-xl border border-border bg-card pb-safe shadow-raised outline-none',
            className
          )}
        >
          <div aria-hidden="true" className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/40" />
          <Drawer.Title className={cn('px-5 pt-3 text-lg font-extrabold', hideTitle && 'sr-only')}>{title}</Drawer.Title>
          {description ? (
            <Drawer.Description className="px-5 text-sm text-muted-foreground">{description}</Drawer.Description>
          ) : (
            <Drawer.Description className="sr-only">{title}</Drawer.Description>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
