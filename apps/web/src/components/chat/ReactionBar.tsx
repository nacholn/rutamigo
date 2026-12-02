'use client';

import { useTranslations } from 'next-intl';
import type { ReactionSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';

/** Reaction pills under a bubble; tapping one toggles my reaction (when allowed). */
export function ReactionBar({
  reactions,
  onToggle,
  align,
  overlap = false,
}: {
  reactions: readonly ReactionSummary[];
  /** Missing = read-only (no buttons). */
  onToggle?: (emoji: string, add: boolean) => void;
  align: 'start' | 'end';
  /** Pills overlap the bubble's bottom edge (Telegram) instead of a line below it. */
  overlap?: boolean;
}) {
  const t = useTranslations('chat.reactions');
  if (reactions.length === 0) return null;
  return (
    <ul
      className={cn(
        'flex flex-wrap gap-0.5',
        overlap ? 'relative -mt-1.5 px-1.5' : 'mt-0.5',
        align === 'end' && 'justify-end'
      )}
      data-testid="reaction-bar"
    >
      {reactions.map((r) => {
        const label = t('summary', { emoji: r.emoji, count: r.count });
        const pill = cn(
          'press relative inline-flex h-6 items-center gap-0.5 rounded-full border-2 px-1.5 text-xs leading-none tabular',
          r.reactedByMe ? 'border-primary bg-primary-soft font-bold text-foreground' : 'border-background bg-card text-foreground'
        );
        return (
          <li key={r.emoji}>
            {onToggle ? (
              <button
                type="button"
                aria-pressed={r.reactedByMe}
                aria-label={label}
                onClick={() => onToggle(r.emoji, !r.reactedByMe)}
                // 24px pill, 44px touch target (the ::before grows the hit area, not the pill).
                className={cn(pill, "before:absolute before:-inset-x-0.5 before:-inset-y-2.5 before:content-['']")}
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
