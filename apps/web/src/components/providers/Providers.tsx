'use client';

import type { ReactNode } from 'react';
import { Toaster } from '@rutamigo/ui';
import { AuthProvider } from '@/contexts/AuthContext';

/** Client providers shared by every page: session/profile and toasts. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      {children}
      <Toaster position="top-center" richColors />
    </AuthProvider>
  );
}
