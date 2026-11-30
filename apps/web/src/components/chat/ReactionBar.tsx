'use client';

import { useTranslations } from 'next-intl';
import type { ReactionSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';

/** Reaction pills under a bubble; tapping one toggles my reaction (when allowed). */
export function ReactionBar({
  reactions,
  onToggle,
  align,
}: {
  reactions: readonly ReactionSummary[];
  /** Missing = read-only (no buttons). */
  onToggle?: (emoji: string, add: boolean) => void;
  align: 'start' | 'end';
}) {
  const t = useTranslations('chat.reactions');
  if (reactions.length === 0) return null;
  return (
    <ul className={cn('mt-1 flex flex-wrap gap-1', align === 'end' && 'justify-end')} data-testid="reaction-bar">
      {reactions.map((r) => {
        const label = t('summary', { emoji: r.emoji, count: r.count });
        const pill = cn(
          'inline-flex min-h-8 items-center gap-1 rounded-full border px-2 text-sm tabular',
          r.reactedByMe ? 'border-secondary bg-secondary-soft font-bold text-secondary' : 'border-border bg-card text-foreground'
        );
        return (
          <li key={r.emoji}>
            {onToggle ? (
              <button
                type="button"
                aria-pressed={r.reactedByMe}
                aria-label={label}
                onClick={() => onToggle(r.emoji, !r.reactedByMe)}
                className={cn(pill, 'min-h-11 pointer-fine:min-h-8')}
              >
                <span aria-hidden="true">{r.emoji}</span>
                <span aria-hidden="true">{r.count}</span>
              </button>
            ) : (
              <span className={pill} role="img" aria-label={label}>
                <span aria-hidden="true">{r.emoji}</span>
                <span aria-hidden="true">{r.count}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
