import type { ReactNode } from 'react';
import { cn } from './utils';

export type SportTone = 'running' | 'trail' | 'trekking' | 'cycling';

/** Literal class names so Tailwind finds them (see @source in each app globals.css). */
const TONES: Record<SportTone, { soft: string; solid: string; dot: string }> = {
  running: {
    soft: 'bg-sport-running-soft text-sport-running-strong',
    solid: 'bg-sport-running text-ink',
    dot: 'bg-sport-running',
  },
  trail: {
    soft: 'bg-sport-trail-soft text-sport-trail-strong',
    solid: 'bg-sport-trail text-ink',
    dot: 'bg-sport-trail',
  },
  trekking: {
    soft: 'bg-sport-trekking-soft text-sport-trekking-strong',
    solid: 'bg-sport-trekking text-ink',
    dot: 'bg-sport-trekking',
  },
  cycling: {
    soft: 'bg-sport-cycling-soft text-sport-cycling-strong',
    solid: 'bg-sport-cycling text-ink',
    dot: 'bg-sport-cycling',
  },
};

/** Pill with the colour of a sport. `solid` for dark or photo backgrounds. */
export function SportBadge({
  sport,
  children,
  variant = 'soft',
  className,
}: {
  sport: SportTone;
  children: ReactNode;
  variant?: 'soft' | 'solid';
  className?: string;
}) {
  const tone = TONES[sport];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide',
        variant === 'solid' ? tone.solid : tone.soft,
        className
      )}
    >
      {variant === 'soft' && <span className={cn('size-1.5 rounded-full', tone.dot)} aria-hidden="true" />}
      {children}
    </span>
  );
}
