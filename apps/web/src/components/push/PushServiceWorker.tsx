'use client';

import { useEffect } from 'react';
import { registerServiceWorker } from '@/lib/push';

/**
 * Registers /sw.js from the private shell (production builds, or dev with
 * NEXT_PUBLIC_ENABLE_SW=true). Registering never asks for permission; the worker only handles
 * push and notification clicks (no offline cache), so it cannot serve stale pages.
 */
export function PushServiceWorker() {
  useEffect(() => {
    void registerServiceWorker();
  }, []);
  return null;
}
