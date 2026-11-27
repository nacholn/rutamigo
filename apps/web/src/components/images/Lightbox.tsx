'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ResponsiveImage } from './ResponsiveImage';

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

const control =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-card text-foreground shadow-card hover:bg-muted disabled:opacity-40 [&_svg]:size-5';

/**
 * Full-screen photo viewer: `large` size (srcSet up to 1440 px), ← / → to move, Esc to close,
 * focus kept inside while open and given back to the opener afterwards. `index === null`
 * renders nothing. `actions` are extra toolbar buttons for the current photo (delete…).
 */
export function Lightbox({
  images,
  index,
  onIndexChange,
  onClose,
  label,
  altOf,
  actions,
}: {
  images: readonly string[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Accessible name of the dialog ("Meetup photos"). */
  label: string;
  /** Alt text of photo `i` (defaults to "Photo 2 of 5"). */
  altOf?: (i: number) => string;
  actions?: ReactNode;
}) {
  const t = useTranslations('images.lightbox');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const open = index !== null && images.length > 0;
  const current = open ? Math.min(Math.max(index, 0), images.length - 1) : 0;
  const count = images.length;

  // Latest handlers for the one keydown listener.
  const state = useRef({ current, count, onIndexChange, onClose });
  state.current = { current, count, onIndexChange, onClose };

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      const s = state.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        s.onClose();
      } else if (e.key === 'ArrowRight' && s.current < s.count - 1) {
        e.preventDefault();
        s.onIndexChange(s.current + 1);
      } else if (e.key === 'ArrowLeft' && s.current > 0) {
        e.preventDefault();
        s.onIndexChange(s.current - 1);
      } else if (e.key === 'Tab' && dialogRef.current) {
        const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const inside = dialogRef.current.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;
  const pathBase = images[current]!;
  const alt = altOf ? altOf(current) : t('photoOf', { current: current + 1, total: count });

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-dialog flex flex-col bg-scrim/95 text-scrim-foreground"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex items-center gap-2 p-3">
        <p className="mr-auto text-sm font-bold tabular" aria-live="polite">
          {t('counter', { current: current + 1, total: count })}
        </p>
        {actions}
        <button ref={closeRef} type="button" className={control} onClick={onClose} aria-label={t('close')}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <ResponsiveImage
          key={pathBase}
          pathBase={pathBase}
          alt={alt}
          size="large"
          sizes="100vw"
          loading="eager"
          className="max-h-full max-w-full rounded-lg bg-transparent object-contain"
        />
        {count > 1 && (
          <>
            <button
              type="button"
              className={`${control} absolute left-3 top-1/2 -translate-y-1/2`}
              onClick={() => onIndexChange(current - 1)}
              disabled={current === 0}
              aria-label={t('previous')}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${control} absolute right-3 top-1/2 -translate-y-1/2`}
              onClick={() => onIndexChange(current + 1)}
              disabled={current === count - 1}
              aria-label={t('next')}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
