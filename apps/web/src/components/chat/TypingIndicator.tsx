'use client';

import { useTranslations } from 'next-intl';

/** "Ana is typing…" under the messages; `names` = who is typing (null = name unknown here). */
export function TypingIndicator({ names }: { names: readonly (string | null)[] }) {
  const t = useTranslations('chat.typing');
  let text: string | null = null;
  if (names.length === 1) text = names[0] ? t('one', { name: names[0] }) : t('someone');
  else if (names.length === 2 && names[0] && names[1]) text = t('two', { first: names[0], second: names[1] });
  else if (names.length >= 2) text = t('many');

  return (
    <div aria-live="polite" className="min-h-6 px-4 text-sm italic text-muted-foreground" data-testid="typing-indicator">
      {text && (
        <p className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex gap-0.5">
            <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground" />
            <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground" />
            <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground" />
          </span>
          {text}
        </p>
      )}
    </div>
  );
}
