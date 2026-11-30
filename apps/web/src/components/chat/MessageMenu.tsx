'use client';

import { useEffect, useRef } from 'react';
import { Pencil, Reply, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { ReactionPicker } from './ReactionPicker';

const item =
  'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-base font-semibold text-foreground hover:bg-muted [&_svg]:size-5';

export interface MessageMenuProps {
  onClose: () => void;
  /** Emojis I already reacted with. */
  mine: ReadonlySet<string>;
  onReact?: (emoji: string, add: boolean) => void;
  onReply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  align: 'start' | 'end';
}

/**
 * The actions of one message (long-press, right click or the "…" button): reactions on top,
 * then reply / edit / delete. A bottom sheet on phones, a popover next to the bubble from sm up.
 * Focus goes to the first action; Escape or a tap outside closes it (focus returns to the opener).
 */
export function MessageMenu({ onClose, mine, onReact, onReply, onEdit, onDelete, align }: MessageMenuProps) {
  const t = useTranslations('chat.message');
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  latest.current = onClose;

  useEffect(() => {
    const node = ref.current;
    node?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        latest.current();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (node && !node.contains(e.target as Node)) latest.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  const run = (action?: () => void) => () => {
    onClose();
    action?.();
  };

  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-overlay bg-scrim/40 sm:hidden" />
      <div
        ref={ref}
        role="dialog"
        aria-label={t('actions')}
        data-testid="message-menu"
        className={cn(
          'fixed inset-x-0 bottom-0 z-dialog rounded-t-3xl border border-border bg-card p-3 pb-safe shadow-raised',
          'sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:mt-1 sm:w-80 sm:rounded-2xl sm:pb-3',
          align === 'end' ? 'sm:right-0' : 'sm:left-0'
        )}
      >
        {onReact && (
          <ReactionPicker
            mine={mine}
            onPick={(emoji, add) => {
              onClose();
              onReact(emoji, add);
            }}
            className="mb-2 justify-center border-b border-border pb-2"
          />
        )}
        <div className="flex flex-col">
          {onReply && (
            <button type="button" className={item} onClick={run(onReply)}>
              <Reply aria-hidden="true" />
              {t('reply')}
            </button>
          )}
          {onEdit && (
            <button type="button" className={item} onClick={run(onEdit)}>
              <Pencil aria-hidden="true" />
              {t('edit')}
            </button>
          )}
          {onDelete && (
            <button type="button" className={cn(item, 'text-destructive')} onClick={run(onDelete)}>
              <Trash2 aria-hidden="true" />
              {t('delete')}
            </button>
          )}
          <button type="button" className={cn(item, 'sm:hidden')} onClick={onClose}>
            <X aria-hidden="true" />
            {t('close')}
          </button>
        </div>
      </div>
    </>
  );
}
