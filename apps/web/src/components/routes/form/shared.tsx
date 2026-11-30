'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ROUTE_LIMITS, type RouteField } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import type { RouteFormDraft, RouteFormError } from '@/lib/routes';

export interface RouteSectionProps {
  draft: RouteFormDraft;
  set: (patch: Partial<RouteFormDraft>) => void;
  /** Translated error of a field, or null. */
  error: (field: RouteField) => string | null;
  idPrefix: string;
}

/**
 * `(field) => message` over the form errors (routes.fieldErrors.<code>). A town "required" with
 * a GPX means none is near the start: it gets its own message.
 */
export function useRouteFieldErrors(errors: readonly RouteFormError[], { gpx }: { gpx: boolean }) {
  const t = useTranslations('routes.fieldErrors');
  return (field: RouteField): string | null => {
    const e = errors.find((x) => x.field === field);
    if (!e || field === 'gpx') return null;
    if (field === 'municipalityId' && e.code === 'required' && gpx) return t('municipalityNearby', { km: ROUTE_LIMITS.municipalityMaxKm });
    return t(e.code as 'required', { min: ROUTE_LIMITS.titleMin, max: field === 'sports' ? ROUTE_LIMITS.sportsMax : ROUTE_LIMITS.titleMax });
  };
}

/** A card holding one block of the form. */
export function RouteFormCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-xl font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

/** A toggle chip (sports, terrain), 44px tall. */
export function ToggleChip({
  pressed,
  onClick,
  disabled,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-bold transition-colors disabled:opacity-50',
        pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-foreground hover:bg-muted'
      )}
    >
      {children}
    </button>
  );
}

/** "Label (optional)". */
export function Optional({ children }: { children: ReactNode }) {
  const common = useTranslations('common');
  return (
    <>
      {children} <span className="font-normal text-muted-foreground">({common('optional')})</span>
    </>
  );
}
