'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/**
 * One query-string param outside the filter panel (a sort toggle, a quick chip): read it and
 * replace it keeping every other param. `null` removes it. Pagination restarts (`cursor` is
 * dropped), like useUrlFilters. Uses useSearchParams: the page needs a <Suspense> boundary.
 */
export function useUrlParam(key: string): [string | null, (value: string | null) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams?.toString() ?? '';
  const value = new URLSearchParams(queryString).get(key);

  const setValue = useCallback(
    (next: string | null) => {
      const params = new URLSearchParams(queryString);
      params.delete('cursor');
      if (next) params.set(key, next);
      else params.delete(key);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [key, queryString, pathname, router]
  );

  return [value, setValue];
}
