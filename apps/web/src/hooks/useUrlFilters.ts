'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** A filter schema: every filter is a string in the query string ('' = not set). */
export type FilterValues = Record<string, string>;

/** Reads the filters in `defaults` from a query string (unknown keys are ignored). */
export function readFilters<T extends FilterValues>(query: string, defaults: T): T {
  const params = new URLSearchParams(query);
  const values = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T & string)[]) {
    const value = params.get(key);
    if (value !== null) values[key] = value as T[keyof T & string];
  }
  return values;
}

/**
 * Writes the filters into a query string: values equal to their default are left out, and
 * params that are not filters (e.g. `?tab=`) are kept. Pagination restarts: `cursor` is dropped.
 */
export function writeFilters<T extends FilterValues>(query: string, values: T, defaults: T): string {
  const params = new URLSearchParams(query);
  params.delete('cursor');
  for (const key of Object.keys(defaults) as (keyof T & string)[]) {
    const value = values[key];
    if (value && value !== defaults[key]) params.set(key, value);
    else params.delete(key);
  }
  return params.toString();
}

export interface UrlFilters<T extends FilterValues> {
  /** What the list fetches with (read from the URL). */
  applied: T;
  /** What the filter panel edits; nothing changes in the list until `apply()`. */
  draft: T;
  setDraft: (patch: Partial<T>) => void;
  apply: () => void;
  /** Drops the draft back to the applied filters. */
  cancel: () => void;
  /** Resets the draft to the defaults (apply to take effect). */
  clear: () => void;
  /** Removes one applied filter right away (filter chips). */
  removeKey: (key: keyof T) => void;
  hasApplied: boolean;
  hasDraft: boolean;
}

/**
 * Search filters for list pages, kept in the URL: going into a detail page and back restores
 * them, entering from the menu starts clean. `defaults` must be stable (module-level const).
 * Uses useSearchParams: the page needs a <Suspense> boundary.
 *
 * @example
 * const DEFAULTS = { sport: '', level: '', municipality: '' };
 * const filters = useUrlFilters(DEFAULTS);
 * const list = usePagedList('/api/private/meetups', filters.applied);
 */
export function useUrlFilters<T extends FilterValues>(defaults: T): UrlFilters<T> {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams?.toString() ?? '';

  const applied = useMemo(() => readFilters(queryString, defaults), [queryString, defaults]);
  const [draft, setDraftState] = useState<T>(applied);

  // Back/forward and chip removal change the URL: follow it.
  useEffect(() => {
    setDraftState(applied);
  }, [applied]);

  const setDraft = useCallback((patch: Partial<T>) => {
    setDraftState((current) => ({ ...current, ...patch }));
  }, []);

  const write = useCallback(
    (values: T) => {
      const next = writeFilters(queryString, values, defaults);
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
    },
    [queryString, defaults, pathname, router]
  );

  const isDefault = (values: T) =>
    (Object.keys(defaults) as (keyof T)[]).every((key) => values[key] === defaults[key]);

  return {
    applied,
    draft,
    setDraft,
    apply: useCallback(() => write(draft), [write, draft]),
    cancel: useCallback(() => setDraftState(applied), [applied]),
    clear: useCallback(() => setDraftState(defaults), [defaults]),
    removeKey: useCallback((key: keyof T) => write({ ...applied, [key]: defaults[key] }), [write, applied, defaults]),
    hasApplied: !isDefault(applied),
    hasDraft: !isDefault(draft),
  };
}
