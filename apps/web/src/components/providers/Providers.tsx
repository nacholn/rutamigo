'use client';

import type { ReactNode } from 'react';
import { Toaster } from '@rutamigo/ui';
import { AuthProvider } from '@/contexts/AuthContext';

/** Client providers shared by every page: session/profile and toasts. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      {children}
      {/* Top of the z scale (theme.css), above dialogs and the tab bar. */}
      <Toaster position="top-center" richColors style={{ zIndex: 'var(--ra-z-toast)' }} />
    </AuthProvider>
  );
}
