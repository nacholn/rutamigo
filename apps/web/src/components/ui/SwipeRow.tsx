'use client';

import type { ReactNode } from 'react';
import { cn } from '@rutamigo/ui';
import { useSwipe } from '@/hooks/useSwipe';

export interface SwipeAction {
  label: string;
  icon: ReactNode;
  /** Background of the revealed action (a token class, e.g. 'bg-secondary text-secondary-foreground'). */
  tone: string;
  onTrigger: () => void;
}

/**
 * A row with swipe shortcuts (UI_PATTERNS.md, "Acciones al deslizar"): swiping right reveals
 * `start` (on the left), swiping left reveals `end`. Triggers at 30 % of the width, springs back.
 * Shortcuts only: every action must also be reachable from a menu (screen readers, mouse).
 */
export function SwipeRow({
  start,
  end,
  children,
  className,
}: {
  start?: SwipeAction;
  end?: SwipeAction;
  children: ReactNode;
  className?: string;
}) {
  const swipe = useSwipe({
    onSwipeRight: start?.onTrigger,
    onSwipeLeft: end?.onTrigger,
    threshold: 0.3,
  });
  const action = swipe.offset > 0 ? start : swipe.offset < 0 ? end : undefined;

  return (
    <div className={cn('relative overflow-hidden', className)} data-testid="swipe-row">
      {action && (
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 flex items-center px-6 text-sm font-bold [&_svg]:size-6',
            action.tone,
            swipe.offset > 0 ? 'justify-start' : 'justify-end'
          )}
        >
          <span className={cn('flex flex-col items-center gap-1 transition-transform duration-fast', swipe.armed ? 'scale-110' : 'scale-90 opacity-80')}>
            {action.icon}
            {action.label}
          </span>
        </div>
      )}
      <div
        {...swipe.handlers}
        style={{ transform: swipe.offset ? `translateX(${swipe.offset}px)` : undefined }}
        className={cn('relative touch-pan-y bg-card', !swipe.dragging && 'transition-transform duration-base ease-standard')}
      >
        {children}
      </div>
    </div>
  );
}
