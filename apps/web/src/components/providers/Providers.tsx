'use client';

import type { ReactNode } from 'react';
import { Toaster } from '@rutamigo/ui';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider, useTheme } from '@/contexts/ThemeContext';
import { FlashToast } from './FlashToast';

/** Client providers shared by every page: theme, session/profile and toasts. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        {children}
        {/* Top of the z scale (theme.css), above dialogs and the tab bar. */}
        <ToasterThemed />
        <FlashToast />
      </AuthProvider>
    </ThemeProvider>
  );
}

/** Sonner follows the resolved theme so toasts are dark on dark. */
function ToasterThemed() {
  const { resolved } = useTheme();
  return <Toaster position="top-center" richColors theme={resolved} style={{ zIndex: 'var(--ra-z-toast)' }} />;
}
