'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useUnsavedChangesGuard } from '@/contexts/UnsavedChangesContext';

export type GuardedRouter = ReturnType<typeof useRouter>;

/**
 * Next's router with push / replace / back routed through the unsaved-changes guard: with a
 * dirty form they ask first. Outside an UnsavedChangesProvider it is the plain router.
 * Use it for every programmatic navigation in private pages.
 */
export function useGuardedRouter(): GuardedRouter {
  const router = useRouter();
  const guard = useUnsavedChangesGuard();

  return useMemo(() => {
    if (!guard) return router;
    return {
      ...router,
      push: (href, options) => guard.push(href, options),
      replace: (href, options) => guard.replace(href, options),
      back: () => guard.back(),
    };
  }, [router, guard]);
}
