'use client';

import { useEffect, useId } from 'react';
import { useUnsavedChangesGuard } from '@/contexts/UnsavedChangesContext';

/**
 * Registers a form as dirty with the global guard (UnsavedChangesProvider): while `isDirty`,
 * in-app links, guarded router calls, browser back and reloads ask before leaving.
 * Compute `isDirty` with `formSnapshot(values) !== savedSnapshot`.
 */
export function useUnsavedChanges(isDirty: boolean): void {
  const id = useId();
  const guard = useUnsavedChangesGuard();
  const setDirty = guard?.setDirty;

  useEffect(() => {
    if (!setDirty) return;
    setDirty(id, isDirty);
    return () => setDirty(id, false);
  }, [setDirty, id, isDirty]);
}
