'use client';

import { useEffect, useId, type FormEvent, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { Button } from '@/components/ui/form';

export interface FilterPanelProps {
  title: string;
  /** Apply the draft (useUrlFilters `apply`) and close the panel. */
  onSearch: () => void;
  /** Discard the draft (`cancel`) and close. Also the X and Escape. */
  onCancel: () => void;
  /** Reset the draft to the defaults (`clear`); the button shows only when `canClear`. */
  onClear?: () => void;
  canClear?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Sticky search-filter panel for list pages. Fields edit a draft; the list changes only on
 * "Search". Enter submits, Escape cancels. Sticks under header + subheader (top-sticky).
 */
export function FilterPanel({
  title,
  onSearch,
  onCancel,
  onClear,
  canClear = false,
  className,
  children,
}: FilterPanelProps) {
  const t = useTranslations('filters');
  const titleId = useId();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSearch();
  };

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      aria-labelledby={titleId}
      className={cn(
        'sticky top-sticky z-subheader mb-6 rounded-2xl border border-border bg-card/95 p-4 shadow-raised backdrop-blur md:p-6',
        className
      )}
    >
      <div className="mb-4 flex items-center gap-3">
        <h2 id={titleId} className="text-lg font-extrabold">
          {title}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          aria-label={t('close')}
          className="ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4">{children}</div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {onClear && canClear && (
          <Button variant="ghost" onClick={onClear} className="px-4">
            {t('clear')}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" onClick={onCancel} className="px-4">
            {t('cancel')}
          </Button>
          <Button type="submit" className="px-5">
            <Search aria-hidden="true" />
            {t('search')}
          </Button>
        </div>
      </div>
    </form>
  );
}
