'use client';

import { type KeyboardEvent, type PointerEvent, type ReactElement, type ReactNode, cloneElement } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { cn } from '@rutamigo/ui';
import { usePointerCoarse } from '@/hooks/usePointerCoarse';
import { Sheet } from './Sheet';

export interface ActionMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  destructive?: boolean;
  /** Current choice (bold + check-like weight). */
  current?: boolean;
}

/** Quick toggles shown in a row above the items (reactions). */
export interface ActionMenuToggle {
  key: string;
  label: string;
  content: ReactNode;
  pressed: boolean;
  onToggle: (pressed: boolean) => void;
}

export interface ActionMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible name of the menu (and the sheet title on touch). */
  title: string;
  /** Small caption above the items (e.g. "Muted until 18:00"). */
  caption?: string;
  items: readonly ActionMenuItem[];
  toggles?: readonly ActionMenuToggle[];
  togglesLabel?: string;
  /**
   * The button that anchors the desktop menu. It toggles `open` with its own onClick; the menu
   * never opens on pointer-down, so a click, a tap or a screen reader all behave the same.
   */
  trigger?: ReactElement<{
    onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
    onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
  }>;
  align?: 'start' | 'end';
  closeLabel?: string;
  'data-testid'?: string;
}

const ITEM =
  'press flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-left text-base font-semibold text-foreground outline-none select-none data-[highlighted]:bg-muted hover:bg-muted focus-visible:bg-muted [&_svg]:size-5 [&_svg]:shrink-0';

const TOGGLE =
  'press inline-flex size-11 items-center justify-center rounded-full text-2xl outline-none data-[highlighted]:bg-muted hover:bg-muted';

/**
 * One menu for every "…" (UI_PATTERNS.md, "Menús"): a Radix dropdown anchored to `trigger` with
 * a fine pointer, a bottom sheet (vaul) on touch. Same items, same order, destructive last.
 * Controlled: `open` can also be set by a long-press or a right click.
 */
export function ActionMenu({
  open,
  onOpenChange,
  title,
  caption,
  items,
  toggles,
  togglesLabel,
  trigger,
  align = 'end',
  closeLabel,
  ...rest
}: ActionMenuProps) {
  const coarse = usePointerCoarse();
  const testId = rest['data-testid'];

  if (coarse || !trigger) {
    const select = (action: () => void) => () => {
      onOpenChange(false);
      action();
    };
    return (
      <>
        {trigger}
        <Sheet open={open} onOpenChange={onOpenChange} title={title} hideTitle data-testid={testId}>
          {caption && <p className="px-3 pb-2 text-xs font-bold uppercase text-muted-foreground">{caption}</p>}
          {toggles && toggles.length > 0 && (
            <div role="group" aria-label={togglesLabel} className="mb-2 flex flex-wrap justify-center gap-1 border-b border-border pb-2">
              {toggles.map((toggle) => (
                <button
                  key={toggle.key}
                  type="button"
                  aria-label={toggle.label}
                  aria-pressed={toggle.pressed}
                  onClick={select(() => toggle.onToggle(!toggle.pressed))}
                  className={cn(TOGGLE, toggle.pressed && 'bg-primary-soft ring-2 ring-primary')}
                >
                  <span aria-hidden="true">{toggle.content}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col">
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={select(item.onSelect)}
                className={cn(ITEM, item.destructive && 'text-destructive', item.current && 'font-extrabold')}
              >
                {item.icon && <span aria-hidden="true" className="contents">{item.icon}</span>}
                {item.label}
              </button>
            ))}
            {closeLabel && (
              <button type="button" onClick={() => onOpenChange(false)} className={cn(ITEM, 'justify-center text-muted-foreground')}>
                {closeLabel}
              </button>
            )}
          </div>
        </Sheet>
      </>
    );
  }

  // Keep Radix from toggling on pointer-down / Enter: the trigger's own onClick does it.
  const anchored = cloneElement(trigger, {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      trigger.props.onPointerDown?.(e);
      e.preventDefault();
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      trigger.props.onKeyDown?.(e);
      if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
      if (e.key === 'Enter' || e.key === ' ') onOpenChange(!open);
    },
  });

  return (
    <Menu.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Menu.Trigger asChild>{anchored}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          aria-label={title}
          data-testid={testId}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className="z-dialog w-72 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-raised outline-none"
        >
          {caption && <Menu.Label className="px-3 py-2 text-xs font-bold uppercase text-muted-foreground">{caption}</Menu.Label>}
          {toggles && toggles.length > 0 && (
            <>
              <Menu.Group aria-label={togglesLabel} className="flex flex-wrap justify-center gap-1 pb-1">
                {toggles.map((toggle) => (
                  <Menu.CheckboxItem
                    key={toggle.key}
                    checked={toggle.pressed}
                    onSelect={() => toggle.onToggle(!toggle.pressed)}
                    aria-label={toggle.label}
                    className={cn(TOGGLE, 'cursor-pointer', toggle.pressed && 'bg-primary-soft ring-2 ring-primary')}
                  >
                    <span aria-hidden="true">{toggle.content}</span>
                  </Menu.CheckboxItem>
                ))}
              </Menu.Group>
              <Menu.Separator className="my-1 h-px bg-border" />
            </>
          )}
          {items.map((item) => (
            <Menu.Item
              key={item.key}
              onSelect={item.onSelect}
              className={cn(ITEM, item.destructive && 'text-destructive', item.current && 'font-extrabold')}
            >
              {item.icon && <span aria-hidden="true" className="contents">{item.icon}</span>}
              {item.label}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
