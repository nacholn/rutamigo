'use client';

import { useCallback } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';

/**
 * Goes back in history through the unsaved-changes guard. With no history (deep link, shared
 * URL, fresh tab) it goes to `fallbackHref` instead of leaving the app.
 */
export function useGoBack(fallbackHref?: string): () => void {
  const router = useGuardedRouter();
  return useCallback(() => {
    if (fallbackHref && window.history.length <= 1) router.push(fallbackHref);
    else router.back();
  }, [router, fallbackHref]);
}

/**
 * Back button (44px). A dirty form asks before leaving: the global guard handles it, so no
 * per-button `confirmLeave` is needed. Shows only the arrow below `sm` unless `showLabel`.
 */
export function BackButton({
  fallbackHref,
  label,
  showLabel = false,
  className,
}: {
  fallbackHref?: string;
  /** Defaults to the translated "Back". */
  label?: string;
  showLabel?: boolean;
  className?: string;
}) {
  const t = useTranslations('common');
  const goBack = useGoBack(fallbackHref);
  const text = label ?? t('back');
  return (
    <button
      type="button"
      onClick={goBack}
      aria-label={showLabel ? undefined : text}
      className={cn(
        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full px-2 text-sm font-bold text-foreground transition-colors hover:bg-muted sm:px-3',
        className
      )}
    >
      <ArrowLeft className="size-5" aria-hidden="true" />
      <span className={showLabel ? undefined : 'sr-only sm:not-sr-only'} aria-hidden={showLabel ? undefined : true}>
        {text}
      </span>
    </button>
  );
}
