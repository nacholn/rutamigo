'use client';

import { useTranslations } from 'next-intl';
import { REACTION_EMOJIS } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';

/** The REACTION_EMOJIS row (the API's whitelist). Emojis I already used are pressed. */
export function ReactionPicker({
  mine,
  onPick,
  className,
}: {
  /** Emojis I already reacted with (pressing them again removes the reaction). */
  mine: ReadonlySet<string>;
  onPick: (emoji: string, add: boolean) => void;
  className?: string;
}) {
  const t = useTranslations('chat.reactions');
  return (
    <div role="group" aria-label={t('picker')} className={cn('flex flex-wrap gap-1', className)}>
      {REACTION_EMOJIS.map((emoji) => {
        const pressed = mine.has(emoji);
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={pressed}
            aria-label={t('add', { emoji })}
            onClick={() => onPick(emoji, !pressed)}
            className={cn(
              'inline-flex size-11 items-center justify-center rounded-full text-2xl transition-transform hover:scale-110',
              pressed ? 'bg-secondary-soft ring-2 ring-secondary' : 'hover:bg-muted'
            )}
          >
            <span aria-hidden="true">{emoji}</span>
          </button>
        );
      })}
    </div>
  );
}
