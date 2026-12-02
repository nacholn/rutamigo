'use client';

import { useTranslations } from 'next-intl';

/** "Ana is typing…" for `names` (who is typing; null = name unknown here), or null. */
export function useTypingText(names: readonly (string | null)[]): string | null {
  const t = useTranslations('chat.typing');
  if (names.length === 1) return names[0] ? t('one', { name: names[0] }) : t('someone');
  if (names.length === 2 && names[0] && names[1]) return t('two', { first: names[0], second: names[1] });
  if (names.length >= 2) return t('many');
  return null;
}

/**
 * The live "typing" region under the messages. In group and meetup chats (`bubble`) a ghost
 * bubble with three bouncing dots and the text; in DMs the header says it, so only the
 * screen-reader text stays here.
 */
export function TypingIndicator({ names, bubble = true }: { names: readonly (string | null)[]; bubble?: boolean }) {
  const text = useTypingText(names);
  return (
    <div aria-live="polite" className="shrink-0 px-4 sm:px-5" data-testid="typing-indicator">
      {text && (
        <div className="mx-auto max-w-3xl">
          {bubble ? (
            <p className="ra-bubble-in mb-1 inline-flex items-center gap-2 rounded-2xl bg-chat-other px-2.5 py-1.5 text-sm text-chat-meta">
              <span aria-hidden="true" className="inline-flex gap-1">
                <span className="ra-typing-dot size-1.5 rounded-full bg-chat-meta" />
                <span className="ra-typing-dot size-1.5 rounded-full bg-chat-meta [animation-delay:150ms]" />
                <span className="ra-typing-dot size-1.5 rounded-full bg-chat-meta [animation-delay:300ms]" />
              </span>
              {text}
            </p>
          ) : (
            <p className="sr-only">{text}</p>
          )}
        </div>
      )}
    </div>
  );
}
