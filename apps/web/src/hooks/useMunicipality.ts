'use client';

import { useEffect, useState } from 'react';
import type { Municipality } from '@rutamigo/config';
import { publicApi } from '@/lib/api';

/** The town of an INE code, looked up once to show its name (filter chips and pickers). */
export function useMunicipality(id: string): [Municipality | null, (m: Municipality | null) => void] {
  const [municipality, setMunicipality] = useState<Municipality | null>(null);
  useEffect(() => {
    if (!id) {
      setMunicipality(null);
      return;
    }
    if (municipality?.id === id) return;
    let cancelled = false;
    void publicApi<Municipality[]>(`/api/public/municipalities?id=${encodeURIComponent(id)}`).then((res) => {
      if (!cancelled && res.ok) setMunicipality(res.data[0] ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [id, municipality?.id]);
  return [municipality, setMunicipality];
}
